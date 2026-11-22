import { randomInt, randomUUID } from "node:crypto";
import { prisma } from "./db.js";

const normalizeCode = (code) => String(code || "").trim().toUpperCase();

async function generateRideCode() {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const code = `CVY-${randomInt(100, 1000)}`;
    if (!(await prisma.ride.findUnique({ where: { rideCode: code }, select: { rideCode: true } }))) return code;
  }
  throw new Error("Could not generate a unique ride code. Try again.");
}

const rideInclude = {
  members: { orderBy: { joinedAt: "asc" } },
  exitRequests: { orderBy: { requestedAt: "desc" } },
  navigation: true,
};

function toPublicRide(ride) {
  if (!ride) return null;
  const members = (ride.members || []).map((member) => ({
    ...member,
    lastUpdate: member.lastUpdate ? new Date(member.lastUpdate).getTime() : null,
    separatedSince: member.separatedSince ? new Date(member.separatedSince).getTime() : null,
    leftAt: member.leftAt ? new Date(member.leftAt).getTime() : null,
    joinedAt: member.joinedAt ? new Date(member.joinedAt).getTime() : null,
    isAdmin: member.riderId === ride.adminId,
    isCreator: member.riderId === ride.creatorId,
  }));
  const leader = members.find((member) => member.role === "leader");
  const tailEnder = members.find((member) => member.role === "tailEnder");
  return {
    rideId: ride.rideId,
    rideCode: ride.rideCode,
    name: ride.name,
    destination: ride.destination,
    creatorId: ride.creatorId,
    adminId: ride.adminId,
    createdAt: new Date(ride.createdAt).getTime(),
    startedAt: ride.startedAt ? new Date(ride.startedAt).getTime() : null,
    endedAt: ride.endedAt ? new Date(ride.endedAt).getTime() : null,
    status: ride.status,
    roles: { leaderId: leader?.riderId || null, tailEnderId: tailEnder?.riderId || null },
    members,
    exitRequests: (ride.exitRequests || []).map((request) => ({
      ...request,
      requestedAt: new Date(request.requestedAt).getTime(),
      reviewedAt: request.reviewedAt ? new Date(request.reviewedAt).getTime() : null,
    })),
    navigation: ride.navigation ? {
      ...ride.navigation,
      updatedAt: new Date(ride.navigation.updatedAt).getTime(),
    } : null,
  };
}

async function createRide({ name, destination, creatorName }) {
  const rideCode = await generateRideCode();
  const rideId = `ride_${randomUUID()}`;
  const creatorId = `rider_${randomUUID()}`;
  const ride = await prisma.ride.create({
    data: {
      rideId, rideCode,
      name: String(name || "Weekend Ride").trim(),
      destination: String(destination || "").trim(),
      creatorId, adminId: creatorId,
      members: { create: {
        riderId: creatorId,
        name: String(creatorName || "Rider").trim(),
        role: "member",
        isAdmin: true,
      } },
      events: { create: {
        riderId: creatorId,
        eventType: "RIDE_CREATED",
        message: "Ride session created",
      } },
    },
    include: rideInclude,
  });
  return { ride: toPublicRide(ride), creatorId };
}

async function joinRide(rideCode, riderName) {
  const code = normalizeCode(rideCode);
  const existing = await prisma.ride.findUnique({
    where: { rideCode: code },
    select: { rideCode: true, status: true },
  });
  if (!existing || existing.status !== "active") return null;
  const riderId = `rider_${randomUUID()}`;
  const name = String(riderName || "Rider").trim();
  await prisma.$transaction([
    prisma.rideMember.create({ data: { riderId, rideCode: code, name } }),
    prisma.rideEvent.create({
      data: { rideCode: code, riderId, eventType: "RIDER_JOINED", message: `${name} joined the ride` },
    }),
  ]);
  return { ride: await getRide(code), riderId };
}

async function getRide(rideCode) {
  const ride = await prisma.ride.findUnique({
    where: { rideCode: normalizeCode(rideCode) },
    include: rideInclude,
  });
  return toPublicRide(ride);
}

async function assignMemberRole(rideCode, adminId, targetRiderId, requestedRole) {
  const code = normalizeCode(rideCode);
  const ride = await prisma.ride.findUnique({
    where: { rideCode: code }, include: { members: true },
  });
  if (!ride) return { error: "Ride not found.", status: 404 };
  if (adminId !== ride.adminId) return { error: "Only the ride Admin can change crew roles.", status: 403 };
  if (!["member", "leader", "tailEnder"].includes(requestedRole)) return { error: "Invalid role.", status: 400 };
  const target = ride.members.find((member) => member.riderId === targetRiderId);
  if (!target || target.status === "left") return { error: "Active crew member not found.", status: 404 };

  await prisma.$transaction(async (tx) => {
    if (requestedRole !== "member") {
      await tx.rideMember.updateMany({
        where: { rideCode: code, role: requestedRole, riderId: { not: targetRiderId } },
        data: { role: "member" },
      });
    }
    await tx.rideMember.update({ where: { riderId: targetRiderId }, data: { role: requestedRole } });
    await tx.rideEvent.create({
      data: {
        rideCode: code, riderId: targetRiderId, eventType: "ROLE_UPDATED",
        message: `Crew role changed to ${requestedRole}`,
        metadata: { role: requestedRole, changedBy: adminId },
      },
    });
  });
  return { ride: await getRide(code) };
}

async function markMemberLeft(rideCode, riderId) {
  const code = normalizeCode(rideCode);
  const member = await prisma.rideMember.findFirst({ where: { rideCode: code, riderId } });
  if (!member) return null;
  await prisma.$transaction([
    prisma.rideMember.update({
      where: { riderId },
      data: { status: "left", online: false, lat: null, lng: null, speed: null, lastUpdate: null, leftAt: new Date(), role: "member" },
    }),
    prisma.rideEvent.create({
      data: { rideCode: code, riderId, eventType: "RIDER_LEFT", message: `${member.name} left the ride` },
    }),
  ]);
  return { ride: await getRide(code) };
}

async function updateNavigation(rideCode, adminId, navigation) {
  const code = normalizeCode(rideCode);
  const ride = await prisma.ride.findUnique({ where: { rideCode: code } });
  if (!ride) return { error: "Ride not found.", status: 404 };
  if (adminId !== ride.adminId) return { error: "Only the ride Admin can update navigation.", status: 403 };
  await prisma.$transaction([
    prisma.rideNavigation.upsert({
      where: { rideCode: code },
      create: { rideCode: code, ...navigation },
      update: navigation,
    }),
    prisma.rideEvent.create({
      data: {
        rideCode: code, riderId: adminId, eventType: "NAVIGATION_SHARED",
        message: "Admin shared a destination and route",
        metadata: { destination: navigation.destinationName },
      },
    }),
  ]);
  return { ride: await getRide(code) };
}

async function setMemberOnline(rideCode, riderId, online) {
  const result = await prisma.rideMember.updateMany({
    where: { rideCode: normalizeCode(rideCode), riderId, status: "riding" },
    data: { online },
  });
  return result.count ? getRide(rideCode) : null;
}

async function updateMemberLocation(rideCode, riderId, { lat, lng, speed }) {
  const result = await prisma.rideMember.updateMany({
    where: { rideCode: normalizeCode(rideCode), riderId, status: "riding" },
    data: { lat, lng, speed: speed == null ? null : speed, lastUpdate: new Date(), online: true },
  });
  return result.count ? getRide(rideCode) : null;
}

export {
  createRide, joinRide, getRide, markMemberLeft, assignMemberRole,
  updateNavigation, setMemberOnline, updateMemberLocation,
};
