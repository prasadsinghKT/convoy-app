import { randomInt, randomUUID } from "node:crypto";
import { prisma } from "./db.js";

const normalizeCode = (code) => String(code || "").trim().toUpperCase();
const rideInclude = {
  exitRequests: { orderBy: { requestedAt: "desc" } },
  navigation: true,
  events: { orderBy: { createdAt: "desc" }, take: 50 },
  members: { orderBy: { joinedAt: "asc" } },
};

async function generateRideCode() {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const code = `CVY-${randomInt(100, 1000)}`;
    if (!(await prisma.ride.findUnique({ where: { rideCode: code }, select: { rideCode: true } }))) return code;
  }
  throw new Error("Could not generate a unique ride code. Try again.");
}

function distanceBetweenKm(a, b) {
  const radians = (degrees) => degrees * Math.PI / 180;
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const lat1 = radians(a.lat);
  const lat2 = radians(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

function calculateMemberDistance(locations = []) {
  let total = 0;
  for (let index = 1; index < locations.length; index += 1) {
    const previous = locations[index - 1];
    const current = locations[index];
    const gapMs = new Date(current.recordedAt).getTime() - new Date(previous.recordedAt).getTime();
    // Ignore implausible GPS jumps and gaps; they can inflate a ride's distance.
    const segment = distanceBetweenKm(previous, current);
    if (gapMs >= 0 && gapMs <= 5 * 60 * 1000 && segment <= 2) total += segment;
  }
  return Number(total.toFixed(2));
}

function toPublicRide(ride) {
  if (!ride) return null;
  const members = (ride.members || []).map((member) => ({
    ...member,
    locations: undefined,
    distanceTravelledKm: calculateMemberDistance(member.locations || []),
    lastKnownLocation: member.locations?.length ? { lat: member.locations[member.locations.length - 1].lat, lng: member.locations[member.locations.length - 1].lng, recordedAt: new Date(member.locations[member.locations.length - 1].recordedAt).getTime() } : null,
    userId: undefined,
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
    rideId: ride.rideId, rideCode: ride.rideCode, name: ride.name,
    destination: ride.destination, creatorId: ride.creatorId, adminId: ride.adminId,
    createdAt: new Date(ride.createdAt).getTime(),
    startedAt: ride.startedAt ? new Date(ride.startedAt).getTime() : null,
    pausedAt: ride.pausedAt ? new Date(ride.pausedAt).getTime() : null,
    totalPausedMs: ride.totalPausedMs || 0,
    endedAt: ride.endedAt ? new Date(ride.endedAt).getTime() : null,
    status: ride.status,
    roles: { leaderId: leader?.riderId || null, tailEnderId: tailEnder?.riderId || null },
    members,
    distanceTravelledKm: Number((members.find((member) => member.riderId === ride.adminId)?.distanceTravelledKm ?? Math.max(0, ...members.map((member) => member.distanceTravelledKm || 0))).toFixed(2)),
    exitRequests: (ride.exitRequests || []).map((request) => ({
      ...request,
      requestedAt: new Date(request.requestedAt).getTime(),
      reviewedAt: request.reviewedAt ? new Date(request.reviewedAt).getTime() : null,
    })),
    events: (ride.events || []).map((event) => ({
      ...event, createdAt: new Date(event.createdAt).getTime(),
    })),
    navigation: ride.navigation ? {
      ...ride.navigation, updatedAt: new Date(ride.navigation.updatedAt).getTime(),
    } : null,
  };
}

async function getRide(rideCode, includeLocationHistory = false) {
  const include = includeLocationHistory
    ? { ...rideInclude, members: { orderBy: { joinedAt: "asc" }, include: { locations: { orderBy: { recordedAt: "asc" } } } } }
    : rideInclude;
  const ride = await prisma.ride.findUnique({
    where: { rideCode: normalizeCode(rideCode) }, include,
  });
  return toPublicRide(ride);
}

async function getRideHistory(rideCode) {
  return getRide(rideCode, true);
}

async function logEvent(tx, rideCode, riderId, eventType, message, metadata) {
  await tx.rideEvent.create({
    data: { rideCode, riderId: riderId || null, eventType, message, metadata: metadata || undefined },
  });
}

async function createRide({ name, destination, creatorName, userId = null, navigation = null }) {
  const rideCode = await generateRideCode();
  const rideId = `ride_${randomUUID()}`;
  const creatorId = `rider_${randomUUID()}`;
  const ride = await prisma.ride.create({
    data: {
      rideId, rideCode, name: String(name || "Weekend Ride").trim(),
      destination: String(destination || "").trim(), creatorId, adminId: creatorId,
      status: "waiting",
      members: { create: { riderId: creatorId, userId, name: String(creatorName || "Rider").trim(), role: "member", isAdmin: true } },
      ...(navigation ? { navigation: { create: navigation } } : {}),
      events: { create: { riderId: creatorId, eventType: "RIDE_CREATED", message: "Ride session created" } },
    }, include: rideInclude,
  });
  return { ride: toPublicRide(ride), creatorId };
}

async function joinRide(rideCode, riderName, userId = null) {
  const code = normalizeCode(rideCode);
  const existing = await prisma.ride.findUnique({ where: { rideCode: code }, select: { rideCode: true, status: true } });
  if (!existing || !["waiting", "active", "paused"].includes(existing.status)) return null;
  const riderId = `rider_${randomUUID()}`;
  const name = String(riderName || "Rider").trim();
  await prisma.$transaction([
    prisma.rideMember.create({ data: { riderId, rideCode: code, name, userId } }),
    prisma.rideEvent.create({ data: { rideCode: code, riderId, eventType: "RIDER_JOINED", message: `${name} joined the ride` } }),
  ]);
  return { ride: await getRide(code), riderId };
}

async function adminRide(rideCode, adminId, userId = null) {
  const ride = await prisma.ride.findUnique({ where: { rideCode: normalizeCode(rideCode) } });
  if (!ride) return { error: "Ride not found.", status: 404 };
  if (!adminId || adminId !== ride.adminId) return { error: "Only the ride Admin can perform this action.", status: 403 };
  const adminMember = await prisma.rideMember.findFirst({ where: { rideCode: ride.rideCode, riderId: ride.adminId } });
  if (adminMember?.userId && adminMember.userId !== userId) return { error: "Sign in with the account that owns this ride Admin role.", status: 403 };
  return { ride };
}

async function updateRideStatus(rideCode, adminId, action, userId = null) {
  const auth = await adminRide(rideCode, adminId, userId);
  if (auth.error) return auth;
  const { ride } = auth;
  const transitions = {
    start: { from: ["waiting", "paused"], to: "active", event: "RIDE_STARTED", message: "Admin started the ride" },
    pause: { from: ["active"], to: "paused", event: "RIDE_PAUSED", message: "Admin paused the ride" },
    resume: { from: ["paused"], to: "active", event: "RIDE_RESUMED", message: "Admin resumed the ride" },
    end: { from: ["active", "paused", "waiting"], to: "completed", event: "RIDE_ENDED", message: "Admin ended the ride" },
  };
  const transition = transitions[action];
  if (!transition) return { error: "Unsupported ride action.", status: 400 };
  if (!transition.from.includes(ride.status)) return { error: `Cannot ${action} a ride that is ${ride.status}.`, status: 409 };
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.ride.update({
      where: { rideCode: ride.rideCode },
      data: {
        status: transition.to,
        ...(action === "start" && !ride.startedAt ? { startedAt: now } : {}),
        ...(action === "pause" ? { pausedAt: now } : {}),
        ...(["resume", "start"].includes(action) && ride.pausedAt ? {
          pausedAt: null,
          totalPausedMs: (ride.totalPausedMs || 0) + Math.max(0, now.getTime() - ride.pausedAt.getTime()),
        } : {}),
        ...(action === "end" ? {
          endedAt: now,
          ...(ride.pausedAt ? { pausedAt: null, totalPausedMs: (ride.totalPausedMs || 0) + Math.max(0, now.getTime() - ride.pausedAt.getTime()) } : {}),
        } : {}),
      },
    });
    await logEvent(tx, ride.rideCode, adminId, transition.event, transition.message);
  });
  return { ride: await getRide(ride.rideCode) };
}

async function assignMemberRole(rideCode, adminId, targetRiderId, requestedRole, userId = null) {
  const auth = await adminRide(rideCode, adminId, userId);
  if (auth.error) return auth;
  const code = normalizeCode(rideCode);
  if (!["member", "leader", "tailEnder"].includes(requestedRole)) return { error: "Invalid role.", status: 400 };
  const target = await prisma.rideMember.findFirst({ where: { rideCode: code, riderId: targetRiderId, status: "riding" } });
  if (!target) return { error: "Active crew member not found.", status: 404 };
  await prisma.$transaction(async (tx) => {
    if (requestedRole !== "member") await tx.rideMember.updateMany({
      where: { rideCode: code, role: requestedRole, riderId: { not: targetRiderId } }, data: { role: "member" },
    });
    await tx.rideMember.update({ where: { riderId: targetRiderId }, data: { role: requestedRole } });
    await logEvent(tx, code, targetRiderId, "ROLE_UPDATED", `Crew role changed to ${requestedRole}`, { role: requestedRole, changedBy: adminId });
  });
  return { ride: await getRide(code) };
}

async function markMemberLeft(rideCode, riderId) {
  const code = normalizeCode(rideCode);
  const member = await prisma.rideMember.findFirst({ where: { rideCode: code, riderId } });
  if (!member || member.status === "left") return null;
  const ride = await prisma.ride.findUnique({ where: { rideCode: code } });
  if (ride?.adminId === riderId && ride.status !== "completed") return { error: "The Admin must end the ride or transfer Admin before leaving.", status: 409 };
  await prisma.$transaction(async (tx) => {
    await tx.rideMember.update({ where: { riderId }, data: { status: "left", online: false, lat: null, lng: null, speed: null, lastUpdate: null, leftAt: new Date(), role: "member" } });
    await logEvent(tx, code, riderId, "RIDER_LEFT", `${member.name} left the ride`);
  });
  return { ride: await getRide(code) };
}

async function requestExit(rideCode, riderId, userId = null) {
  const code = normalizeCode(rideCode);
  const member = await prisma.rideMember.findFirst({ where: { rideCode: code, riderId, status: "riding" } });
  if (!member) return { error: "Active crew member not found.", status: 404 };
  if (member.userId && member.userId !== userId) return { error: "Sign in with the account linked to this rider.", status: 403 };
  if (member.isAdmin) return { error: "Admin cannot request to leave. End the ride or transfer Admin first.", status: 409 };
  const existing = await prisma.exitRequest.findFirst({ where: { rideCode: code, riderId, status: "pending" } });
  if (existing) return { ride: await getRide(code) };
  await prisma.$transaction(async (tx) => {
    await tx.exitRequest.create({ data: { rideCode: code, riderId } });
    await logEvent(tx, code, riderId, "EXIT_REQUESTED", `${member.name} requested to leave`);
  });
  return { ride: await getRide(code) };
}

async function reviewExitRequest(rideCode, adminId, requestId, decision, userId = null) {
  const auth = await adminRide(rideCode, adminId, userId);
  if (auth.error) return auth;
  if (!["approved", "rejected"].includes(decision)) return { error: "Invalid decision.", status: 400 };
  const request = await prisma.exitRequest.findFirst({ where: { id: requestId, rideCode: normalizeCode(rideCode), status: "pending" } });
  if (!request) return { error: "Pending exit request not found.", status: 404 };
  await prisma.$transaction(async (tx) => {
    await tx.exitRequest.update({ where: { id: requestId }, data: { status: decision, reviewedAt: new Date(), reviewedBy: adminId } });
    if (decision === "approved") await tx.rideMember.update({ where: { riderId: request.riderId }, data: { status: "left", online: false, leftAt: new Date(), lat: null, lng: null, speed: null } });
    await logEvent(tx, normalizeCode(rideCode), adminId, decision === "approved" ? "EXIT_APPROVED" : "EXIT_REJECTED", `Exit request ${decision}`, { requestId, riderId: request.riderId });
  });
  return { ride: await getRide(rideCode) };
}

async function updateNavigation(rideCode, adminId, navigation, userId = null) {
  const auth = await adminRide(rideCode, adminId, userId);
  if (auth.error) return auth;
  const code = normalizeCode(rideCode);
  await prisma.$transaction(async (tx) => {
    await tx.rideNavigation.upsert({ where: { rideCode: code }, create: { rideCode: code, ...navigation }, update: navigation });
    await logEvent(tx, code, adminId, "NAVIGATION_SHARED", "Admin shared a destination and route", { destination: navigation.destinationName });
  });
  return { ride: await getRide(code) };
}

async function createSos(rideCode, riderId, details = "", userId = null) {
  const code = normalizeCode(rideCode);
  const member = await prisma.rideMember.findFirst({
    where: { rideCode: code, riderId, status: "riding" },
    include: { user: { select: { emergencyContactName: true, emergencyContactPhone: true } } },
  });
  if (!member) return { error: "Active crew member not found.", status: 404 };
  if (member.userId && member.userId !== userId) return { error: "Sign in with the account linked to this rider.", status: 403 };
  const alert = {
    eventType: "SOS_ALERT",
    message: `SOS from ${member.name}`,
    metadata: {
      details: String(details).slice(0, 500), lat: member.lat, lng: member.lng,
      emergencyContactName: member.user?.emergencyContactName || null,
      emergencyContactPhone: member.user?.emergencyContactPhone || null,
    },
  };
  await prisma.rideEvent.create({
    data: {
      rideCode: code, riderId, eventType: alert.eventType, message: alert.message,
      metadata: { details: alert.metadata.details, lat: alert.metadata.lat, lng: alert.metadata.lng },
    },
  });
  return { ride: await getRide(code), alert };
}

async function setMemberOnline(rideCode, riderId, online) {
  const result = await prisma.rideMember.updateMany({
    where: { rideCode: normalizeCode(rideCode), riderId, status: "riding" }, data: { online },
  });
  return result.count ? getRide(rideCode) : null;
}

async function updateMemberLocation(rideCode, riderId, { lat, lng, speed }) {
  const code = normalizeCode(rideCode);
  const result = await prisma.rideMember.updateMany({
    where: { rideCode: code, riderId, status: "riding" },
    data: { lat, lng, speed: speed == null ? null : speed, lastUpdate: new Date(), online: true },
  });
  if (!result.count) return null;

  const last = await prisma.locationHistory.findFirst({
    where: { rideCode: code, riderId }, orderBy: { recordedAt: "desc" }, select: { recordedAt: true },
  });
  if (!last || Date.now() - last.recordedAt.getTime() >= 30000) {
    await prisma.locationHistory.create({ data: { rideCode: code, riderId, lat, lng, speed: speed == null ? null : speed } });
  }

  // Evaluate adjacent crew members in convoy order after each GPS update.
  const ride = await prisma.ride.findUnique({ where: { rideCode: code }, include: { members: true } });
  if (ride?.status === "active") {
    const active = ride.members.filter((m) => m.status === "riding" && m.online && m.lat != null && m.lng != null);
    const leader = active.find((m) => m.role === "leader");
    const tail = active.find((m) => m.role === "tailEnder");
    const ordered = [...(leader ? [leader] : []), ...active.filter((m) => m.role !== "leader" && m.role !== "tailEnder"), ...(tail ? [tail] : [])];
    const toRad = (v) => v * Math.PI / 180;
    const events = [];
    for (let i = 1; i < ordered.length; i += 1) {
      const ahead = ordered[i - 1], behind = ordered[i];
      const dLat = toRad(behind.lat - ahead.lat), dLng = toRad(behind.lng - ahead.lng);
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(ahead.lat)) * Math.cos(toRad(behind.lat)) * Math.sin(dLng / 2) ** 2;
      const meters = 2 * 6371000 * Math.asin(Math.sqrt(h));
      if (meters > 150) {
        const since = behind.separatedSince || new Date();
        const confirmed = Date.now() - since.getTime() >= 15000;
        await prisma.rideMember.update({ where: { riderId: behind.riderId }, data: { separated: confirmed, separatedSince: since, separationDistance: Math.round(meters), separationType: confirmed ? "confirmed" : "warning" } });
        if (confirmed && !behind.separated) events.push({ riderId: behind.riderId, message: behind.name + " is more than 150 m behind the convoy", distance: Math.round(meters) });
      } else if (behind.separated || behind.separatedSince) {
        await prisma.rideMember.update({ where: { riderId: behind.riderId }, data: { separated: false, separatedSince: null, separationDistance: null, separationType: null } });
        if (behind.separated) events.push({ riderId: behind.riderId, message: behind.name + " has rejoined the convoy" });
      }
    }
    if (events.length) await prisma.$transaction(events.map((event) => prisma.rideEvent.create({
      data: { rideCode: code, riderId: event.riderId, eventType: event.message.includes("rejoined") ? "SEPARATION_CLEARED" : "SEPARATION_ALERT", message: event.message, metadata: { distance: event.distance } },
    })));
  }
  return getRide(code);
}

export {
  createRide, joinRide, getRide, getRideHistory, markMemberLeft, assignMemberRole, updateNavigation,
  setMemberOnline, updateMemberLocation, updateRideStatus, requestExit, reviewExitRequest, createSos,
};