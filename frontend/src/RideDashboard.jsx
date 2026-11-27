
import { useEffect, useState, useRef } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polyline,
  useMap,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./RideDashboard.css";

const API = import.meta.env.VITE_API_URL || "http://localhost:4000";

// GPS LOCATION
function useCurrentLocation() {
  const [location, setLocation] = useState(null);
  const [gpsStatus, setGpsStatus] = useState("Waiting for GPS");
  const [gpsError, setGpsError] = useState("");

  useEffect(() => {
    if (!navigator.geolocation) {
      setGpsStatus("GPS not supported");
      setGpsError("Your browser does not support GPS.");
      return;
    }

    let watchId;

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocation({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
          speed: position.coords.speed,
        });

        setGpsStatus("GPS tracking active");
        setGpsError("");

        watchId = navigator.geolocation.watchPosition(
          (updatedPosition) => {
            setLocation({
              lat: updatedPosition.coords.latitude,
              lng: updatedPosition.coords.longitude,
              accuracy: updatedPosition.coords.accuracy,
              speed: updatedPosition.coords.speed,
            });

            setGpsStatus("GPS tracking active");
            setGpsError("");
          },
          (error) => {
            setGpsStatus("GPS unavailable");
            setGpsError(error.message);
          },
          {
            enableHighAccuracy: true,
            maximumAge: 1000,
            timeout: 20000,
          }
        );
      },
      (error) => {
        setGpsStatus("Location permission required");
        setGpsError(error.message);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 20000,
      }
    );

    return () => {
      if (watchId !== undefined) {
        navigator.geolocation.clearWatch(watchId);
      }
    };
  }, []);

  return { location, gpsStatus, gpsError };
}

// HAVERSINE DISTANCE
function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (value) => (value * Math.PI) / 180;

  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) ** 2;

  return (
    2 *
    R *
    Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  );
}


// Return only the route ahead of the rider, trimming the portion already travelled.
function getRemainingRoute(routePoints, location) {
  if (!routePoints || routePoints.length < 2 || !location) return routePoints;

  const latScale = 111320;
  const lngScale = Math.cos((location.lat * Math.PI) / 180) * 111320;
  let nearestIndex = 0;
  let nearestDistance = Infinity;
  let nearestPoint = null;

  for (let i = 0; i < routePoints.length - 1; i += 1) {
    const a = routePoints[i];
    const b = routePoints[i + 1];
    const ax = (a[1] - location.lng) * lngScale;
    const ay = (a[0] - location.lat) * latScale;
    const bx = (b[1] - location.lng) * lngScale;
    const by = (b[0] - location.lat) * latScale;
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared
      ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared))
      : 0;
    const projectedX = ax + t * dx;
    const projectedY = ay + t * dy;
    const distance = Math.hypot(projectedX, projectedY);

    if (distance < nearestDistance) {
      nearestDistance = distance;
      nearestIndex = i;
      nearestPoint = [
        a[0] + t * (b[0] - a[0]),
        a[1] + t * (b[1] - a[1]),
      ];
    }
  }

  // Keep the full route if GPS is clearly away from it (e.g. before navigation starts).
  if (nearestDistance > 250 || !nearestPoint) return routePoints;

  return [nearestPoint, ...routePoints.slice(nearestIndex + 1)];
}

// MAP CONTROLLER
function MapController({
  location,
  follow,
  recenterRequest,
}) {
  const map = useMap();

  useEffect(() => {
    if (location && follow) {
      map.panTo([location.lat, location.lng], { animate: false });
    }
  }, [location, follow, map]);

  useEffect(() => {
    if (location && recenterRequest > 0) {
      // Recenter without forcing a particular zoom level.
      map.panTo([location.lat, location.lng], { animate: false });
    }
  }, [recenterRequest, location, map]);

  return null;
}

// CURRENT RIDER GPS MARKER
const currentLocationIcon = L.divIcon({
  className: "convoy-marker",
  html: `
    <div class="gps-marker">
      <div class="gps-marker-dot"></div>
    </div>
  `,
  iconSize: [30, 30],
  iconAnchor: [15, 15],
});

// OTHER RIDERS' MARKER
function createCrewIcon(isAdmin, role) {
  const color = isAdmin
    ? "#dc8b27"
    : role === "leader"
      ? "#2563eb"
      : role === "tailEnder"
        ? "#7c3aed"
        : "#315c3c";

  return L.divIcon({
    className: "crew-map-marker",
    html: `
      <div style="
        width: 34px;
        height: 34px;
        border-radius: 50% 50% 50% 0;
        transform: rotate(-45deg);
        background: ${color};
        border: 3px solid white;
        box-shadow: 0 2px 8px rgba(0,0,0,.35);
        display: flex;
        align-items: center;
        justify-content: center;
      ">
        <div style="
          width: 9px;
          height: 9px;
          background: white;
          border-radius: 50%;
        "></div>
      </div>
    `,
    iconSize: [34, 34],
    iconAnchor: [17, 34],
  });
}

// SEPARATION COUNTDOWN
function SeparationTimer({ distance, elapsed, alert }) {
  const remaining = Math.max(15 - elapsed, 0);
  const circumference = 2 * Math.PI * 47;
  const progress = remaining / 15;
  const color = alert ? "#dc2626" : "#ea580c";

  return (
    <section
      className={`separation-countdown-card ${
        alert ? "separation-critical" : "separation-warning"
      }`}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 18,
        padding: 20,
        margin: "14px 0",
        borderRadius: 18,
        border: `1px solid ${alert ? "#fecaca" : "#fed7aa"}`,
        background: alert ? "#fff1f2" : "#fff7ed",
        color: alert ? "#991b1b" : "#9a3412",
        boxShadow: alert
          ? "0 8px 28px rgba(220,38,38,.16)"
          : "0 8px 24px rgba(234,88,12,.10)",
      }}
    >
      <style>{`
        @keyframes convoyPulse {
          0%, 100% {
            box-shadow: 0 0 0 0 rgba(220,38,38,.22);
          }
          50% {
            box-shadow: 0 0 0 10px rgba(220,38,38,0);
          }
        }
        .separation-critical {
          animation: convoyPulse 1.5s infinite;
        }
      `}</style>

      <div style={{ minWidth: 180, flex: "1 1 220px" }}>
        <div style={{
          fontSize: 12,
          fontWeight: 800,
          letterSpacing: "1.5px",
          marginBottom: 7,
        }}>
          {alert ? "⚠ RIDER SEPARATED" : "⚠ RIDER FALLING BEHIND"}
        </div>

        <div style={{ fontSize: 14 }}>
          {alert
            ? "Separation limit reached. Regroup with your convoy."
            : "A crew member is outside the 150 m safety distance."}
        </div>

        <div style={{ fontSize: 14, fontWeight: 800, marginTop: 10 }}>
          Distance from convoy: {distance} m
        </div>
      </div>

      <div style={{
        width: 112,
        height: 112,
        flex: "0 0 112px",
        position: "relative",
        display: "grid",
        placeItems: "center",
      }}>
        <svg width="112" height="112" viewBox="0 0 112 112">
          <circle
            cx="56"
            cy="56"
            r="47"
            fill="none"
            stroke={alert ? "#fecaca" : "#fed7aa"}
            strokeWidth="9"
          />

          <circle
            cx="56"
            cy="56"
            r="47"
            fill="none"
            stroke={color}
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - progress)}
            transform="rotate(-90 56 56)"
            style={{ transition: "stroke-dashoffset .25s linear" }}
          />
        </svg>

        <div style={{
          position: "absolute",
          textAlign: "center",
        }}>
          <div style={{
            fontSize: 30,
            fontWeight: 800,
            lineHeight: 1,
            fontVariantNumeric: "tabular-nums",
          }}>
            {alert ? 0 : remaining}
          </div>
          <div style={{
            fontSize: 10,
            fontWeight: 800,
            letterSpacing: 1,
            marginTop: 5,
          }}>
            SEC LEFT
          </div>
        </div>
      </div>
    </section>
  );
}

// MAIN DASHBOARD
export default function RideDashboard({
  ride,
  onLeave,
  currentRiderId,
  socket,
}) {
  // Define admin permission before effects that reference it.
  const isRideAdmin = currentRiderId === (ride.adminId || ride.creatorId);

  const { location, gpsStatus, gpsError } = useCurrentLocation();

  const [follow, setFollow] = useState(true);
  const [recenterRequest, setRecenterRequest] = useState(0);

  // DESTINATION
  const [destination, setDestination] = useState("");
  const [destinationName, setDestinationName] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [selectedDestination, setSelectedDestination] = useState(null);
  const [showSuggestions, setShowSuggestions] = useState(false);

  // ROUTE
  const [route, setRoute] = useState(null);
  const [distance, setDistance] = useState(null);
  const [duration, setDuration] = useState(null);
  const [routeLoading, setRouteLoading] = useState(false);

  // AUTOMATIC OFF-ROUTE REROUTING
  const rerouteInFlight = useRef(false);
  const lastRerouteAt = useRef(0);

  // Approximate distance from the GPS fix to the nearest point on the
  // displayed route. Local projection is sufficient for this short distance.
  function distanceFromRouteMeters(point, routePoints) {
    if (!point || !routePoints || routePoints.length < 2) return Infinity;
    const latScale = 111320;
    const lngScale = Math.cos((point.lat * Math.PI) / 180) * 111320;
    let nearest = Infinity;

    for (let i = 0; i < routePoints.length - 1; i += 1) {
      const a = routePoints[i];
      const b = routePoints[i + 1];
      const ax = (a[1] - point.lng) * lngScale;
      const ay = (a[0] - point.lat) * latScale;
      const bx = (b[1] - point.lng) * lngScale;
      const by = (b[0] - point.lat) * latScale;
      const dx = bx - ax;
      const dy = by - ay;
      const lengthSquared = dx * dx + dy * dy;
      const t = lengthSquared
        ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lengthSquared))
        : 0;
      nearest = Math.min(nearest, Math.hypot(ax + t * dx, ay + t * dy));
    }
    return nearest;
  }

  useEffect(() => {
    const targetLat = Number(
      selectedDestination?.lat ?? ride.navigation?.destinationLat
    );
    const targetLng = Number(
      selectedDestination?.lng ?? ride.navigation?.destinationLng
    );

    if (
      !location ||
      !route ||
      route.length < 2 ||
      !Number.isFinite(targetLat) ||
      !Number.isFinite(targetLng) ||
      location.accuracy > 50 ||
      rerouteInFlight.current
    ) return;

    const offRouteMeters = distanceFromRouteMeters(location, route);
    // Ignore small GPS drift; require a cooldown to avoid repeated requests.
    if (offRouteMeters < 80 || Date.now() - lastRerouteAt.current < 30000) return;

    rerouteInFlight.current = true;
    lastRerouteAt.current = Date.now();

    (async () => {
      try {
        const url =
          `https://router.project-osrm.org/route/v1/driving/` +
          `${location.lng},${location.lat};${targetLng},${targetLat}` +
          `?overview=full&geometries=geojson`;
        const response = await fetch(url);
        if (!response.ok) throw new Error("Route request failed");
        const data = await response.json();
        if (data.code !== "Ok" || !data.routes?.length) {
          throw new Error("No alternate route found");
        }

        const next = data.routes[0];
        const nextRoute = next.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
        setRoute(nextRoute);
        setDistance((next.distance / 1000).toFixed(1));
        setDuration(Math.ceil(next.duration / 60));
        setNotice("You left the planned route. Navigation has been recalculated.");

        // Only the ride admin publishes the replacement shared route.
        if (isRideAdmin) {
          const navigationResponse = await fetch(
            `${API}/api/rides/${encodeURIComponent(ride.rideCode)}/navigation`,
            {
              method: "PUT",
              headers: {
                "Content-Type": "application/json",
                ...(localStorage.getItem("convoy.authToken")
                  ? { Authorization: `Bearer ${localStorage.getItem("convoy.authToken")}` }
                  : {}),
              },
              body: JSON.stringify({
                adminId: currentRiderId,
                destination: ride.navigation?.destination || destination,
                destinationName: ride.navigation?.destinationName || destinationName,
                destinationLat: targetLat,
                destinationLng: targetLng,
                route: nextRoute,
                distance: (next.distance / 1000).toFixed(1),
                duration: Math.ceil(next.duration / 60),
              }),
            }
          );
          if (!navigationResponse.ok) {
            throw new Error("Rerouted locally, but could not sync the shared route.");
          }
        }
      } catch (error) {
        setNotice(error.message || "Automatic rerouting failed.");
      } finally {
        rerouteInFlight.current = false;
      }
    })();

  }, [
    location,
    route,
    selectedDestination,
    ride.navigation,
    ride.rideCode,
    isRideAdmin,
    currentRiderId,
    destination,
    destinationName,
  ]);

  // RECEIVE SHARED NAVIGATION FROM THE BACKEND
  useEffect(() => {
    const navigation = ride.navigation;
    if (!navigation) return;

    setRoute(navigation.route || null);
    setDistance(navigation.distance ?? null);
    setDuration(navigation.duration ?? null);
    setDestination(navigation.destination || "");
    setDestinationName(navigation.destinationName || "");
    setSelectedDestination({
      lat: navigation.destinationLat,
      lng: navigation.destinationLng,
      name: navigation.destinationName || navigation.destination,
    });
    setFollow(false);
  }, [ride.navigation]);

  // GENERAL
  const [notice, setNotice] = useState("");
  const [moving, setMoving] = useState(ride.status === "active");
  const [actionLoading, setActionLoading] = useState(false);
  const [exitLoading, setExitLoading] = useState(false);
  const [sosAlert, setSosAlert] = useState(null);
  const [elapsedNow, setElapsedNow] = useState(Date.now());
  const [showCrew, setShowCrew] = useState(false);
  const [showActivity, setShowActivity] = useState(false);

  // SEPARATION SIMULATION
  const [simulatedRiderLocation, setSimulatedRiderLocation] = useState(null);
  const [separationDistance, setSeparationDistance] = useState(null);
  const [separationTimer, setSeparationTimer] = useState(0);
  const [separationAlert, setSeparationAlert] = useState(false);

  const separationStartedAt = useRef(null);

  useEffect(() => { setMoving(ride.status === "active"); }, [ride.status]);
  useEffect(() => { const timer = setInterval(() => setElapsedNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    if (!socket) return;
    const onSos = (alert) => setSosAlert(alert || { message: "A crew member needs help." });
    const onRideNotification = (notification) => { if (notification?.message) setNotice(notification.message); };
    socket.on("sos_alert", onSos);
    socket.on("ride_notification", onRideNotification);
    return () => { socket.off("sos_alert", onSos); socket.off("ride_notification", onRideNotification); };
  }, [socket]);

  // CREW DATA
  const activeMembers = (ride.members || []).filter(
    (member) => member.status !== "left"
  );

  function getMemberRole(member) {
    if (member.role === "leader") return "Leader";
    if (member.role === "tailEnder") return "Tail Ender";
    return "Member";
  }

  // SEND LOCATION TO BACKEND
  useEffect(() => {
    if (!socket || !location) return;

    const sendLocation = () => {
      if (!socket.connected) return;

      socket.emit("location_update", {
        lat: location.lat,
        lng: location.lng,
        speed: location.speed,
      });
    };

    sendLocation();
    socket.on("connect", sendLocation);

    return () => {
      socket.off("connect", sendLocation);
    };
  }, [socket, location]);

  // ADMIN ROLE MANAGEMENT
  async function updateMemberRole(member, role) {
    if (!isRideAdmin) return;

    try {
      const response = await fetch(
        `${API}/api/rides/${encodeURIComponent(
          ride.rideCode
        )}/members/${encodeURIComponent(member.riderId)}/role`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          ...(localStorage.getItem("convoy.authToken") ? { Authorization: `Bearer ${localStorage.getItem("convoy.authToken")}` } : {}),
          },
          body: JSON.stringify({
            adminId: currentRiderId,
            role,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not update rider role.");
      }

      setNotice(data.message || "Crew role updated.");
    } catch (error) {
      setNotice(error.message || "Could not update rider role.");
    }
  }

  // LIVE DESTINATION SUGGESTIONS - ADMIN ONLY
  useEffect(() => {
    if (!isRideAdmin) return;

    const query = destination.trim();

    if (query.length < 2 || selectedDestination) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    const controller = new AbortController();

    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `https://photon.komoot.io/api/?q=${encodeURIComponent(
            query
          )}&limit=5&lang=en`,
          { signal: controller.signal }
        );

        if (!response.ok) {
          throw new Error("Location search failed.");
        }

        const data = await response.json();

        const places = (data.features || [])
          .map((feature) => {
            const properties = feature.properties || {};
            const coordinates = feature.geometry?.coordinates || [];

            return {
              name:
                properties.name ||
                properties.city ||
                properties.street ||
                "Unnamed place",

              address: [
                properties.street,
                properties.city,
                properties.state,
                properties.country,
              ]
                .filter(Boolean)
                .filter(
                  (value, index, values) =>
                    values.indexOf(value) === index
                )
                .join(", "),

              lat: Number(coordinates[1]),
              lng: Number(coordinates[0]),
            };
          })
          .filter(
            (place) =>
              Number.isFinite(place.lat) &&
              Number.isFinite(place.lng)
          );

        setSuggestions(places);
        setShowSuggestions(places.length > 0);
      } catch (error) {
        if (error.name !== "AbortError") {
          console.error("Location suggestions:", error);
          setSuggestions([]);
          setShowSuggestions(false);
        }
      }
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [destination, selectedDestination, isRideAdmin]);

  function selectDestination(place) {
    if (!isRideAdmin) return;

    setDestination(place.name);
    setSelectedDestination(place);
    setSuggestions([]);
    setShowSuggestions(false);
  }

  // RECENTER MAP
  function recenterMap() {
    if (!location) {
      setNotice("Waiting for your GPS location.");
      return;
    }

    setFollow(true);
    setRecenterRequest((previous) => previous + 1);
    setNotice("Map recentered on your current location.");
  }

  // DESTINATION SEARCH AND ROUTE - ADMIN ONLY
  async function searchDestination(e) {
    e.preventDefault();

    if (!isRideAdmin) return;

    if (!location) {
      setNotice("Wait until your GPS location is available.");
      return;
    }

    if (!destination.trim()) {
      setNotice("Enter a destination.");
      return;
    }

    setRouteLoading(true);
    setNotice("Searching for destination...");

    try {
      let destinationResult;

      if (selectedDestination) {
        destinationResult = {
          lat: selectedDestination.lat,
          lon: selectedDestination.lng,
          display_name: [
            selectedDestination.name,
            selectedDestination.address,
          ].filter(Boolean).join(", "),
        };
      } else {
        const searchUrl =
          `https://photon.komoot.io/api/?q=${encodeURIComponent(
            destination.trim()
          )}&limit=1&lang=en`;

        const searchResponse = await fetch(searchUrl);

        if (!searchResponse.ok) {
          throw new Error("Destination search failed.");
        }

        const searchResults = await searchResponse.json();
        const firstFeature = searchResults.features?.[0];

        if (!firstFeature) {
          throw new Error("Destination not found.");
        }

        destinationResult = {
          lat: firstFeature.geometry.coordinates[1],
          lon: firstFeature.geometry.coordinates[0],
          display_name: [
            firstFeature.properties.name,
            firstFeature.properties.city,
            firstFeature.properties.state,
            firstFeature.properties.country,
          ].filter(Boolean).join(", "),
        };
      }

      const destinationLat = Number(destinationResult.lat);
      const destinationLng = Number(destinationResult.lon);

      setDestinationName(destinationResult.display_name);

      const routeUrl =
        `https://router.project-osrm.org/route/v1/driving/` +
        `${location.lng},${location.lat};` +
        `${destinationLng},${destinationLat}` +
        `?overview=full&geometries=geojson`;

      const routeResponse = await fetch(routeUrl);

      if (!routeResponse.ok) {
        throw new Error("Route calculation failed.");
      }

      const routeData = await routeResponse.json();

      if (routeData.code !== "Ok" || !routeData.routes?.length) {
        throw new Error("No driving route found.");
      }

      const selectedRoute = routeData.routes[0];

      const routeCoordinates =
        selectedRoute.geometry.coordinates.map(
          ([lng, lat]) => [lat, lng]
        );

      const calculatedDistance = (
        selectedRoute.distance / 1000
      ).toFixed(1);

      const calculatedDuration = Math.ceil(
        selectedRoute.duration / 60
      );

      // Update Admin's map immediately.
      setRoute(routeCoordinates);
      setDistance(calculatedDistance);
      setDuration(calculatedDuration);
      setFollow(false);

      // SHARE ROUTE WITH ALL CREW MEMBERS
      const navigationResponse = await fetch(
        `${API}/api/rides/${encodeURIComponent(
          ride.rideCode
        )}/navigation`,
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          ...(localStorage.getItem("convoy.authToken") ? { Authorization: `Bearer ${localStorage.getItem("convoy.authToken")}` } : {}),
          },
          body: JSON.stringify({
            adminId: currentRiderId,
            destination,
            destinationName: destinationResult.display_name,
            destinationLat,
            destinationLng,
            route: routeCoordinates,
            distance: calculatedDistance,
            duration: calculatedDuration,
          }),
        }
      );

      const navigationData = await navigationResponse.json();

      if (!navigationResponse.ok) {
        throw new Error(
          navigationData.error ||
            "Could not share navigation with the crew."
        );
      }

      setNotice("Route calculated and shared with your convoy!");
    } catch (error) {
      setNotice(error.message || "Unable to calculate route.");
      setRoute(null);
      setDistance(null);
      setDuration(null);
    } finally {
      setRouteLoading(false);
    }
  }

  // SEPARATION DETECTION - DEMO SIMULATION
  useEffect(() => {
    if (!location || !simulatedRiderLocation) {
      separationStartedAt.current = null;
      setSeparationDistance(null);
      setSeparationTimer(0);
      setSeparationAlert(false);
      return;
    }

    const distanceBetweenRiders = calculateDistance(
      location.lat,
      location.lng,
      simulatedRiderLocation.lat,
      simulatedRiderLocation.lng
    );

    setSeparationDistance(Math.round(distanceBetweenRiders));

    if (distanceBetweenRiders <= 150) {
      separationStartedAt.current = null;
      setSeparationTimer(0);
      setSeparationAlert(false);
      return;
    }

    if (separationStartedAt.current === null) {
      separationStartedAt.current = Date.now();
    }

    const interval = setInterval(() => {
      const elapsed = Math.floor(
        (Date.now() - separationStartedAt.current) / 1000
      );

      setSeparationTimer(elapsed);

      if (elapsed >= 15) {
        setSeparationAlert(true);
      }
    }, 250);

    return () => clearInterval(interval);
  }, [location, simulatedRiderLocation]);

  // SIMULATE SEPARATION
  function simulateSeparation() {
    if (!location) {
      setNotice("Waiting for GPS location.");
      return;
    }

    if (simulatedRiderLocation) {
      setSimulatedRiderLocation(null);
      separationStartedAt.current = null;
      setSeparationDistance(null);
      setSeparationTimer(0);
      setSeparationAlert(false);
      setNotice("Separation simulation stopped.");
      return;
    }

    setSimulatedRiderLocation({
      lat: location.lat + 0.002,
      lng: location.lng,
    });

    separationStartedAt.current = null;
    setSeparationTimer(0);
    setSeparationAlert(false);
    setNotice("Simulated Rider B moved beyond 150 metres.");
  }

  function bringRiderBack() {
    if (!location) return;

    setSimulatedRiderLocation({
      lat: location.lat,
      lng: location.lng,
    });

    separationStartedAt.current = null;
    setSeparationTimer(0);
    setSeparationAlert(false);
    setNotice("Simulated rider returned to the group.");
  }

  async function changeRideStatus(action) {
    if (!isRideAdmin || actionLoading) return;
    setActionLoading(true);
    try {
      const response = await fetch(API + "/api/rides/" + encodeURIComponent(ride.rideCode) + "/status", { method: "PUT", headers: { "Content-Type": "application/json", ...(localStorage.getItem("convoy.authToken") ? { Authorization: `Bearer ${localStorage.getItem("convoy.authToken")}` } : {}) }, body: JSON.stringify({ adminId: currentRiderId, action }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update ride status.");
      setMoving(data.ride.status === "active");
      setNotice("Ride " + data.ride.status + ". Your crew has been updated.");
    } catch (error) { setNotice(error.message); } finally { setActionLoading(false); }
  }
  function toggleRide() {
    if (!location && ride.status === "waiting") { setNotice("Waiting for GPS location."); return; }
    changeRideStatus(ride.status === "active" ? "pause" : ride.status === "paused" ? "resume" : "start");
  }
  async function requestToLeave() {
    setExitLoading(true);
    try {
      const response = await fetch(API + "/api/rides/" + encodeURIComponent(ride.rideCode) + "/exit-requests", { method: "POST", headers: { "Content-Type": "application/json", ...(localStorage.getItem("convoy.authToken") ? { Authorization: `Bearer ${localStorage.getItem("convoy.authToken")}` } : {}) }, body: JSON.stringify({ riderId: currentRiderId }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not request exit.");
      setNotice("Exit request sent to the Admin.");
    } catch (error) { setNotice(error.message); } finally { setExitLoading(false); }
  }
  async function reviewExit(requestId, decision) {
    try {
      const response = await fetch(API + "/api/rides/" + encodeURIComponent(ride.rideCode) + "/exit-requests/" + encodeURIComponent(requestId), { method: "PUT", headers: { "Content-Type": "application/json", ...(localStorage.getItem("convoy.authToken") ? { Authorization: `Bearer ${localStorage.getItem("convoy.authToken")}` } : {}) }, body: JSON.stringify({ adminId: currentRiderId, decision }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not review request.");
      setNotice("Exit request " + decision + ".");
    } catch (error) { setNotice(error.message); }
  }
  async function sendSos() {
    if (!window.confirm("Send an SOS alert to everyone in this ride?")) return;
    try {
      const response = await fetch(API + "/api/rides/" + encodeURIComponent(ride.rideCode) + "/sos", { method: "POST", headers: { "Content-Type": "application/json", ...(localStorage.getItem("convoy.authToken") ? { Authorization: `Bearer ${localStorage.getItem("convoy.authToken")}` } : {}) }, body: JSON.stringify({ riderId: currentRiderId, details: location ? "Current GPS location attached to ride event." : "GPS unavailable." }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not send SOS.");
      setNotice("SOS alert shared with connected crew members.");
    } catch (error) { setNotice(error.message); }
  }

  // LEAVE RIDE
  function leaveRide() {
    if (
      window.confirm("Are you sure you want to leave this ride?")
    ) {
      setMoving(false);
      setSimulatedRiderLocation(null);
      onLeave();
    }
  }

  // CREW MEMBERS WITH VALID GPS COORDINATES
  const otherRiders = activeMembers.filter((member) => {
    return (
      member.riderId !== currentRiderId &&
      member.lat !== null &&
      member.lng !== null &&
      Number.isFinite(Number(member.lat)) &&
      Number.isFinite(Number(member.lng))
    );
  });

  // DASHBOARD UI
  return (
    <main className="dashboard-container demo-dashboard">

      {/* HEADER */}
      <header className="dashboard-header">
        <div>
          <div className="dashboard-brand">
            ◉ CONVOY
            <span className="demo-label">GPS</span>
          </div>

          <h1>{ride.name || ride.rideName || "My Ride"}</h1>

          <p>
            Destination: {ride.navigation?.destinationName ||
              ride.destinationName ||
              ride.destination ||
              destinationName ||
              "Not set"}
          </p>

          {/* RIDE CODE WITH COPY BUTTON */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 12,
              margin: "10px 0",
            }}
          >
            <span>
              Ride code: <strong>{ride.rideCode}</strong>
            </span>

            <button
              type="button"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                padding: "8px 14px",
                border: "1px solid #dce6dc",
                borderRadius: 8,
                background: "#edf1e7",
                color: "#294634",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
              }}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(ride.rideCode);
                  setNotice("Ride code copied! Share it with your friends.");
                } catch {
                  setNotice("Unable to copy. Please copy the ride code manually.");
                }
              }}
            >
              ▢ Copy Code
            </button>
          </div>

          <span className="status-pill">
            ● {ride.status === "active" ? "RIDE IN PROGRESS" : ride.status === "paused" ? "RIDE PAUSED" : ride.status === "completed" ? "RIDE COMPLETED" : "WAITING TO START"}
          </span>
        </div>

        <div className="header-actions">
          <button
            className="secondary-button"
            onClick={() => setShowCrew((previous) => !previous)}
          >
            Crew ({activeMembers.length})
          </button>
          <button
            className="secondary-button"
            onClick={() => setShowActivity((previous) => !previous)}
            aria-expanded={showActivity}
          >
            Activity
          </button>

          {!isRideAdmin && <button className="secondary-button" onClick={requestToLeave} disabled={exitLoading}>{exitLoading ? "Sending..." : "Request to leave"}</button>}
          {isRideAdmin && ride.status !== "completed" && <button className="secondary-button" onClick={() => changeRideStatus("end")} disabled={actionLoading}>End ride</button>}
          <button className="secondary-button" onClick={leaveRide} disabled={isRideAdmin && ride.status !== "completed"} title={isRideAdmin && ride.status !== "completed" ? "End the ride before leaving" : "Leave ride"}>Leave ride</button>
        </div>
      </header>

      {/* GPS STATUS */}
      <section className="demo-status">
        ● {gpsStatus}

        {location && (
          <span>
            {" "}· Accuracy ±{Math.round(location.accuracy)} m
          </span>
        )}
      </section>

      {gpsError && (
        <section className="notification-panel">
          <h3>GPS error</h3>
          <p>{gpsError}</p>
          <p>Check your browser location permission.</p>
        </section>
      )}

      {/* DESTINATION SEARCH - ADMIN ONLY */}
      {isRideAdmin && (
        <section className="destination-panel">
          <form
            className="destination-form"
            onSubmit={searchDestination}
          >
            <div style={{ position: "relative", width: "100%" }}>
              <input
                type="text"
                value={destination}
                onChange={(e) => {
                  setDestination(e.target.value);
                  setSelectedDestination(null);
                  setDestinationName("");
                  setRoute(null);
                  setDistance(null);
                  setDuration(null);
                }}
                onFocus={() => {
                  if (suggestions.length > 0) {
                    setShowSuggestions(true);
                  }
                }}
                onBlur={() => {
                  setTimeout(
                    () => setShowSuggestions(false),
                    150
                  );
                }}
                placeholder="Enter destination (e.g. Mysuru)"
                autoComplete="off"
              />

              {showSuggestions && suggestions.length > 0 && (
                <div
                  className="destination-suggestions"
                  style={{
                    position: "absolute",
                    top: "100%",
                    left: 0,
                    right: 0,
                    zIndex: 2000,
                    maxHeight: 220,
                    overflowY: "auto",
                    background: "#fff",
                    border: "1px solid #d8e2d8",
                    borderRadius: 8,
                    boxShadow: "0 4px 12px rgba(0,0,0,.12)",
                  }}
                >
                  {suggestions.map((place, index) => (
                    <button
                      type="button"
                      key={`${place.lat}-${place.lng}-${index}`}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => selectDestination(place)}
                    >
                      <strong>{place.name}</strong>
                      {place.address && (
                        <>
                          <br />
                          <small>{place.address}</small>
                        </>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              className="primary-button"
              type="submit"
              disabled={routeLoading}
            >
              {routeLoading ? "Searching..." : "Navigate"}
            </button>
          </form>

          {destinationName && (
            <div className="route-info">
              <strong>{destinationName}</strong>
              {distance !== null && duration !== null && (
                <span>{distance} km · {duration} min</span>
              )}
            </div>
          )}
        </section>
      )}

      {/* MEMBER DESTINATION DISPLAY */}
      {!isRideAdmin && (
        <section className="demo-status">
          <strong>Ride destination:</strong>{" "}
          {ride.navigation?.destinationName ||
            ride.navigation?.destination ||
            ride.destination ||
            "Waiting for Admin to set destination"}
        </section>
      )}

      {/* SEPARATION TIMER */}
      {simulatedRiderLocation && separationDistance !== null && (
        separationDistance > 150 ? (
          <SeparationTimer
            distance={separationDistance}
            elapsed={separationTimer}
            alert={separationAlert}
          />
        ) : (
          <section className="demo-status">
            ✓ Simulated rider is within the safe distance ({separationDistance} m).
          </section>
        )
      )}

      {activeMembers.some((member) => member.separated) && (
        <section className="separation-alert" role="alert">
          <div className="alert-icon">!</div>
          <div className="alert-content"><h2>Convoy separation detected</h2>
            {activeMembers.filter((member) => member.separated).map((member) => (
              <p key={member.riderId}><strong>{member.name}</strong> is {member.separationDistance || "more than 150"} m from the rider ahead. Please regroup.</p>
            ))}
          </div>
        </section>
      )}

      {sosAlert && <section className="sos-banner" role="alert"><strong>SOS ALERT</strong><span>{sosAlert.message || "A crew member needs help."}{sosAlert.metadata?.emergencyContactName && <small>Emergency contact: {sosAlert.metadata.emergencyContactName} · {sosAlert.metadata.emergencyContactPhone}</small>}</span><button onClick={() => setSosAlert(null)}>Dismiss</button></section>}

      <section className="ride-overview-strip">
        <div><span>RIDE STATUS</span><strong>{ride.status?.toUpperCase() || "WAITING"}</strong></div>
        <div><span>RIDE DURATION</span><strong>{ride.startedAt ? Math.floor(Math.max(0, ((ride.endedAt || elapsedNow) - ride.startedAt - (ride.totalPausedMs || 0) - (ride.status === "paused" && ride.pausedAt ? elapsedNow - ride.pausedAt : 0)) / 60000)) + " min" : "Not started"}</strong></div>
        <div><span>CREW ONLINE</span><strong>{activeMembers.filter((member) => member.online).length}/{activeMembers.length}</strong></div>
      </section>

      {(ride.exitRequests || []).some((request) => request.status === "pending" && (isRideAdmin || request.riderId === currentRiderId)) && (
        <section className="crew-panel">
          <h2>{isRideAdmin ? "Exit requests" : "Your exit request"}</h2>
          {(ride.exitRequests || []).filter((request) => request.status === "pending" && (isRideAdmin || request.riderId === currentRiderId)).map((request) => (
            <div className="exit-request-item" key={request.id}>
              <div><strong>{activeMembers.find((member) => member.riderId === request.riderId)?.name || "Crew member"}</strong><p>Requested {new Date(request.requestedAt).toLocaleString()}</p></div>
              {isRideAdmin ? <div className="control-buttons"><button className="approve-button" onClick={() => reviewExit(request.id, "approved")}>Approve</button><button className="reject-button" onClick={() => reviewExit(request.id, "rejected")}>Reject</button></div> : <span>Waiting for Admin approval</span>}
            </div>
          ))}
        </section>
      )}

      {showActivity && (
        <section className="crew-panel map-drawer activity-drawer">
          <div className="section-heading">
            <h2>Ride activity</h2>
            <button className="secondary-button" onClick={() => setShowActivity(false)}>Close</button>
          </div>
          <span className="activity-subtitle">Latest events</span>
          {(ride.events || []).slice(0, 8).map((event) => (
            <div className="activity-row" key={event.id}>
              <span className="activity-dot" />
              <div><strong>{event.message}</strong><small>{new Date(event.createdAt).toLocaleString()}</small></div>
            </div>
          ))}
          {(!ride.events || ride.events.length === 0) && <p>No activity recorded yet.</p>}
        </section>
      )}

      {/* MAP */}
      <section className="nav-map-card">
        <div className="map-topbar">
          <div>
            <strong>Navigation</strong>

            <small>
              {location
                ? `${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}`
                : "Waiting for GPS"}
            </small>
          </div>

          <div className="map-top-actions">
            {isRideAdmin && (
              <>
                <button
                  className="secondary-button"
                  onClick={simulateSeparation}
                  disabled={!location}
                >
                  {simulatedRiderLocation
                    ? "Stop Simulation"
                    : "Simulate Separation"}
                </button>

                {simulatedRiderLocation && (
                  <button
                    className="secondary-button"
                    onClick={bringRiderBack}
                  >
                    Bring Rider Back
                  </button>
                )}
              </>
            )}

            <button
              className={follow ? "active-map-btn" : ""}
              onClick={() => setFollow((previous) => !previous)}
            >
              {follow ? "Auto-follow ON" : "Auto-follow OFF"}
            </button>
          </div>
        </div>

        <MapContainer
          center={[12.9716, 77.5946]}
          zoom={17}
          zoomControl={true}
          className="convoy-map nav-map"
        >
          <TileLayer
            attribution="&copy; OpenStreetMap contributors"
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />

          <MapController
            location={location}
            follow={follow}
            recenterRequest={recenterRequest}
          />

          {/* CURRENT RIDER */}
          {location && (
            <Marker
              position={[location.lat, location.lng]}
              icon={currentLocationIcon}
            >
              <Popup>
                <strong>{ride.riderName || "You"}</strong>
                <br />
                Your current location
                <br />
                GPS accuracy: ±{Math.round(location.accuracy)} m
              </Popup>
            </Marker>
          )}

          {/* OTHER RIDERS' LIVE LOCATIONS */}
          {otherRiders.map((member) => (
            <Marker
              key={member.riderId}
              position={[
                Number(member.lat),
                Number(member.lng),
              ]}
              icon={createCrewIcon(member.isAdmin, member.role)}
            >
              <Popup>
                <strong>{member.name}</strong>
                <br />
                {getMemberRole(member)}
                {member.isAdmin ? " · Admin" : ""}
                <br />
                <span>{member.online ? "Live location" : "Last known location · offline"}</span>
                <br />
                {member.lastUpdate
                  ? `Updated ${new Date(member.lastUpdate).toLocaleTimeString()}`
                  : "Location sharing active"}
              </Popup>
            </Marker>
          ))}

          {/* SIMULATED RIDER */}
          {simulatedRiderLocation && (
            <Marker
              position={[
                simulatedRiderLocation.lat,
                simulatedRiderLocation.lng,
              ]}
            >
              <Popup>
                <strong>Simulated Rider B</strong>
                <br />
                Test rider location
              </Popup>
            </Marker>
          )}

          {/* SHARED ROUTE */}
          {route && (
            <Polyline
              positions={getRemainingRoute(route, location)}
              renderer={L.canvas({ padding: 0.5 })}
              pathOptions={{
                color: "#2563eb",
                weight: 7,
                opacity: 0.9,
              }}
            />
          )}

          {route && route.length > 0 && (
            <Marker position={route[route.length - 1]}>
              <Popup>
                <strong>Destination</strong>
                <br />
                {destination}
              </Popup>
            </Marker>
          )}
        </MapContainer>

        <button
          className="recenter-button"
          onClick={recenterMap}
        >
          ◎ Recenter
        </button>

        <div className="navigation-bottom">
          <div className="next-turn">
            <span className="turn-arrow">➤</span>

            <div>
              <strong>
                {route ? "Route ready" : "Waiting for navigation"}
              </strong>

              <small>
                {route
                  ? "Blue line shows your driving route"
                  : "Your GPS location is shown on the map"}
              </small>
            </div>
          </div>

          <div className="nav-metrics">
            <div>
              <small>DISTANCE</small>
              <strong>{distance !== null ? `${distance} km` : "--"}</strong>
            </div>

            <div>
              <small>EST. TIME</small>
              <strong>{duration !== null ? `${duration} min` : "--"}</strong>
            </div>
          </div>
        </div>

        {/* LIVE RIDER COUNT */}
        <div style={{
          padding: "10px 14px",
          fontSize: 12,
          color: "#64748b",
          borderTop: "1px solid #e5e7eb",
        }}>
          <strong>{otherRiders.length}</strong>{" "}
          other rider(s) with a location update
        </div>
      </section>

      {/* CREW */}
      {showCrew && (
        <section className="crew-panel">
          <div className="section-heading">
            <div>
              <h2>Your crew ({activeMembers.length})</h2>

              {isRideAdmin && (
                <small style={{ color: "#64748b" }}>
                  Admin controls: assign crew roles
                </small>
              )}
            </div>

            <button
              className="secondary-button"
              onClick={() => setShowCrew(false)}
            >
              Close
            </button>
          </div>

          {activeMembers.map((member) => {
            const isYou = member.riderId === currentRiderId;

            return (
              <div className="crew-row" key={member.riderId}>
                <span
                  className="crew-dot"
                  style={{
                    background: member.online ? "#16a34a" : "#94a3b8",
                  }}
                />

                <div>
                  <strong>
                    {member.name}
                    {isYou ? " (You)" : ""}
                  </strong>

                  <small>
                    {getMemberRole(member)}
                    {" · "}
                    {member.online ? "Online" : "Offline"}
                    {member.isAdmin ? " · Admin" : ""}
                    {member.lat != null && member.lng != null
                      ? " · GPS active"
                      : " · Waiting for GPS"}
                  </small>

                  {isRideAdmin && (
                    <div style={{ marginTop: 8 }}>
                      <label
                        htmlFor={`role-${member.riderId}`}
                        style={{
                          marginRight: 8,
                          fontSize: 12,
                        }}
                      >
                        Assign role
                      </label>

                      <select
                        id={`role-${member.riderId}`}
                        value={
                          member.role === "leader"
                            ? "leader"
                            : member.role === "tailEnder"
                              ? "tailEnder"
                              : "member"
                        }
                        onChange={(event) =>
                          updateMemberRole(member, event.target.value)
                        }
                        style={{
                          padding: "6px 8px",
                          border: "1px solid #d8e2d8",
                          borderRadius: 6,
                          background: "#fff",
                          color: "#243b2b",
                        }}
                      >
                        <option value="member">Member</option>
                        <option value="leader">Leader</option>
                        <option value="tailEnder">Tail Ender</option>
                      </select>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {activeMembers.length === 0 && (
            <p>No riders have joined this ride yet.</p>
          )}
        </section>
      )}

      {/* MESSAGE */}
      {notice && (
        <section className="demo-status">
          {notice}
        </section>
      )}

      {/* FIXED CONTROLS */}
      <section className="bottom-control-panel">
        <div className="control-main">
          {isRideAdmin ? (
            <button
              className={moving ? "pause-ride" : "start-ride"}
              onClick={toggleRide}
              disabled={actionLoading || ride.status === "completed"}
            >
              {actionLoading ? "Updating..." : ride.status === "active" ? "Ⅱ Pause ride" : ride.status === "paused" ? "▶ Resume ride" : ride.status === "completed" ? "Ride completed" : "▶ Start ride"}
            </button>
          ) : (
            <div
              className="member-ride-status"
              style={{
                padding: "12px 16px",
                borderRadius: 10,
                background: "#edf1e7",
                color: "#294634",
                fontWeight: 600,
                textAlign: "center",
              }}
            >
              {ride.status === "active" ? "Ride is live — stay with your convoy" : ride.status === "paused" ? "Ride paused by Admin" : ride.status === "completed" ? "This ride has ended" : "Waiting for Admin to start the ride"}
            </div>
          )}

          <button
            className="secondary-button"
            onClick={() => setShowCrew((previous) => !previous)}
          >
            ☷ Crew
          </button>
        </div>

        <div className="control-secondary">
          <button
            className="secondary-button"
            onClick={recenterMap}
          >
            ◎ Recenter
          </button>

          <button className="emergency-button" onClick={sendSos}>SOS</button>
        </div>

        <p>GPS enabled · Live crew connected</p>
      </section>
    </main>
  );
}
