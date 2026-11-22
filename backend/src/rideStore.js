import { randomInt, randomUUID } from "crypto";

const rides = new Map();

function generateRideCode() {
  let code;

  do {
    code = `CVY-${randomInt(100, 1000)}`;
  } while (rides.has(code));

  return code;
}

// CREATE RIDE
function createRide({ name, destination, creatorName }) {
  const rideCode = generateRideCode();
  const rideId = `ride_${randomUUID()}`;
  const creatorId = `rider_${randomUUID()}`;

  const ride = {
    rideId,
    rideCode,
    name: name || "Weekend Ride",
    destination: destination || "",
    creatorId,

    // Admin permission is separate from crew role.
    adminId: creatorId,

    createdAt: Date.now(),
    members: new Map(),
    exitRequests: new Map(),

    roles: {
      leaderId: null,
      tailEnderId: null,
    },
  };

  ride.members.set(creatorId, {
    riderId: creatorId,
    name: creatorName || "Rider",
    role: "member",
    isAdmin: true,
    online: false,
    status: "riding",
    lat: null,
    lng: null,
    speed: null,
    lastUpdate: null,
    separated: false,
    separatedSince: null,
    leftAt: null,
  });

  rides.set(rideCode, ride);

  return { ride, creatorId };
}

// JOIN RIDE
function joinRide(rideCode, riderName) {
  const code = String(rideCode || "").trim().toUpperCase();
  const ride = rides.get(code);

  if (!ride) return null;

  const riderId = `rider_${randomUUID()}`;

  const member = {
    riderId,
    name: riderName || "Rider",
    role: "member",
    isAdmin: false,
    online: false,
    status: "riding",
    lat: null,
    lng: null,
    speed: null,
    lastUpdate: null,
    separated: false,
    separatedSince: null,
    leftAt: null,
  };

  ride.members.set(riderId, member);

  return { ride, riderId };
}

// ASSIGN CREW ROLE
function assignMemberRole(
  rideCode,
  adminId,
  targetRiderId,
  requestedRole
) {
  const ride = getRide(rideCode);

  if (!ride) {
    return { error: "Ride not found.", status: 404 };
  }

  // Admin permission is checked separately from crew role.
  if (adminId !== ride.adminId) {
    return {
      error: "Only the ride Admin can change crew roles.",
      status: 403,
    };
  }

  if (!["member", "leader", "tailEnder"].includes(requestedRole)) {
    return {
      error: "Invalid role.",
      status: 400,
    };
  }

  const target = ride.members.get(targetRiderId);

  if (!target || target.status === "left") {
    return {
      error: "Active crew member not found.",
      status: 404,
    };
  }

  // Assign Leader. Clear the previous Leader.
  if (requestedRole === "leader") {
    const previousLeaderId = ride.roles.leaderId;

    if (previousLeaderId && previousLeaderId !== targetRiderId) {
      const previousLeader = ride.members.get(previousLeaderId);

      if (previousLeader && previousLeader.status !== "left") {
        previousLeader.role = "member";
      }
    }

    // A rider cannot be both Leader and Tail Ender.
    if (ride.roles.tailEnderId === targetRiderId) {
      ride.roles.tailEnderId = null;
    }

    ride.roles.leaderId = targetRiderId;
    target.role = "leader";
  }

  // Assign Tail Ender. Clear the previous Tail Ender.
  else if (requestedRole === "tailEnder") {
    const previousTailEnderId = ride.roles.tailEnderId;

    if (
      previousTailEnderId &&
      previousTailEnderId !== targetRiderId
    ) {
      const previousTailEnder =
        ride.members.get(previousTailEnderId);

      if (
        previousTailEnder &&
        previousTailEnder.status !== "left"
      ) {
        previousTailEnder.role = "member";
      }
    }

    // A rider cannot be both Tail Ender and Leader.
    if (ride.roles.leaderId === targetRiderId) {
      ride.roles.leaderId = null;
    }

    ride.roles.tailEnderId = targetRiderId;
    target.role = "tailEnder";
  }

  // Change the rider back to Member.
  else {
    if (ride.roles.leaderId === targetRiderId) {
      ride.roles.leaderId = null;
    }

    if (ride.roles.tailEnderId === targetRiderId) {
      ride.roles.tailEnderId = null;
    }

    target.role = "member";
  }

  return { ride, member: target };
}

// GET RIDE
function getRide(rideCode) {
  return (
    rides.get(String(rideCode || "").trim().toUpperCase()) ||
    null
  );
}

// MARK MEMBER LEFT
function markMemberLeft(rideCode, riderId) {
  const ride = getRide(rideCode);

  if (!ride) return null;

  const member = ride.members.get(riderId);

  if (!member) return null;

  member.status = "left";
  member.online = false;
  member.lat = null;
  member.lng = null;
  member.speed = null;
  member.lastUpdate = null;
  member.leftAt = Date.now();

  if (ride.roles.leaderId === riderId) {
    ride.roles.leaderId = null;
  }

  if (ride.roles.tailEnderId === riderId) {
    ride.roles.tailEnderId = null;
  }

  member.role = "member";

  return { ride, member };
}

// PUBLIC RIDE DATA
function ridePublicView(ride) {
  return {
    rideId: ride.rideId,
    rideCode: ride.rideCode,
    name: ride.name,
    destination: ride.destination,
    creatorId: ride.creatorId,
    adminId: ride.adminId,

    roles: { ...ride.roles },

    members: Array.from(ride.members.values()).map((member) => ({
      ...member,
      role:
        member.riderId === ride.roles.leaderId
          ? "leader"
          : member.riderId === ride.roles.tailEnderId
            ? "tailEnder"
            : "member",

      isAdmin: member.riderId === ride.adminId,
      isCreator: member.riderId === ride.creatorId,
    })),

    exitRequests: Array.from(ride.exitRequests.values()),
  };
}

export {
  createRide,
  joinRide,
  getRide,
  markMemberLeft,
  assignMemberRole,
  ridePublicView,
};