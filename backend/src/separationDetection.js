// Role-based convoy separation detection.
// Roles: leader, member, tailEnder
//
// Leader monitors the rider immediately behind.
// Members monitor riders immediately ahead and behind.
// Tail Ender monitors the rider immediately ahead.
//
// Existing demo thresholds:
// 150 meters and 15 seconds.

const DEMO_SEPARATION_RADIUS_METERS = 150;
const DEMO_CONFIRM_BUFFER_MS = 15 * 1000;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

function distanceMeters(a, b) {
  if (
    a.lat == null ||
    a.lng == null ||
    b.lat == null ||
    b.lng == null
  ) {
    return null;
  }

  const R = 6371000;

  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);

  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) *
      Math.cos(lat2) *
      Math.sin(dLng / 2) ** 2;

  return 2 * R * Math.asin(Math.sqrt(h));
}

// Return active riders in convoy order.
// Leader first, Tail Ender last.
function getOrderedRiders(ride) {
  const members = Array.from(ride.members.values()).filter(
    (member) =>
      member.online &&
      member.status === "riding" &&
      member.lat != null &&
      member.lng != null
  );

  const leader = members.find(
    (member) => member.role === "leader"
  );

  const tailEnder = members.find(
    (member) => member.role === "tailEnder"
  );

  const middleRiders = members.filter(
    (member) =>
      member.role !== "leader" &&
      member.role !== "tailEnder"
  );

  // Put the leader at the front and tail ender at the back.
  return [
    ...(leader ? [leader] : []),
    ...middleRiders,
    ...(tailEnder ? [tailEnder] : []),
  ];
}

function resetSeparation(member) {
  member.separated = false;
  member.separatedSince = null;
  member.separationType = null;
  member.separationDistance = null;
}

// Check one pair of consecutive riders.
function checkPair(ahead, behind, now, events) {
  const distance = distanceMeters(ahead, behind);

  if (distance == null) return;

  const isFar = distance > DEMO_SEPARATION_RADIUS_METERS;

  // Store separation state on the rider behind.
  const monitoredRider = behind;

  if (isFar) {
    if (!monitoredRider.separatedSince) {
      monitoredRider.separatedSince = now;
    }

    monitoredRider.separationDistance = Math.round(distance);

    const duration =
      now - monitoredRider.separatedSince;

    if (
      duration >= DEMO_CONFIRM_BUFFER_MS &&
      !monitoredRider.separated
    ) {
      monitoredRider.separated = true;

      events.push({
        riderId: monitoredRider.riderId,
        name: monitoredRider.name,
        role: monitoredRider.role,
        distance: Math.round(distance),
        aheadRiderId: ahead.riderId,
        aheadRiderName: ahead.name,
        justTriggered: true,
      });
    }
  } else {
    if (monitoredRider.separated) {
      events.push({
        riderId: monitoredRider.riderId,
        name: monitoredRider.name,
        role: monitoredRider.role,
        distance: Math.round(distance),
        aheadRiderId: ahead.riderId,
        aheadRiderName: ahead.name,
        justCleared: true,
      });
    }

    resetSeparation(monitoredRider);
  }
}

// Runs after every location update.
function evaluateSeparation(ride) {
  const orderedRiders = getOrderedRiders(ride);

  const events = [];
  const now = Date.now();

  if (orderedRiders.length < 2) {
    return events;
  }

  // Check every pair of consecutive riders.
  for (let i = 1; i < orderedRiders.length; i++) {
    const ahead = orderedRiders[i - 1];
    const behind = orderedRiders[i];

    checkPair(ahead, behind, now, events);
  }

  return events;
}

export {
  distanceMeters,
  getOrderedRiders,
  evaluateSeparation,
  DEMO_SEPARATION_RADIUS_METERS,
  DEMO_CONFIRM_BUFFER_MS,
};