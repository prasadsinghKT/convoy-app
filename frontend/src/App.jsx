import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import RideDashboard from "./RideDashboard";
import "./App.css";

const API = import.meta.env.VITE_API_URL || "http://localhost:4000";
const RIDE_SESSION_KEY = "convoy.activeRide";
const AUTH_TOKEN_KEY = "convoy.authToken";
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";

export default function App() {
  const [mode, setMode] = useState(null);
  const [authMode, setAuthMode] = useState("welcome");
  const [account, setAccount] = useState(null);
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authName, setAuthName] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [emergencyContactName, setEmergencyContactName] = useState("");
  const [emergencyContactPhone, setEmergencyContactPhone] = useState("");
  const [profileName, setProfileName] = useState("");
  const [bikeBrand, setBikeBrand] = useState("");
  const [bikeModel, setBikeModel] = useState("");
  const [bikeType, setBikeType] = useState("");
  const [ridingExperience, setRidingExperience] = useState("");
  const [experienceOpen, setExperienceOpen] = useState(false);
  const [bikeTypeOpen, setBikeTypeOpen] = useState(false);
  const [accountRides, setAccountRides] = useState([]);
  const [selectedHistoryRide, setSelectedHistoryRide] = useState(null);
  const [historyDetailLoading, setHistoryDetailLoading] = useState(false);

  const [riderName, setRiderName] = useState("");
  const [rideName, setRideName] = useState("Weekend Ride");
  const [destination, setDestination] = useState("");
  const [createDestinationSuggestions, setCreateDestinationSuggestions] = useState([]);
  const [selectedCreateDestination, setSelectedCreateDestination] = useState(null);
  const [rideCodeInput, setRideCodeInput] = useState("");

  const [ride, setRide] = useState(null);
  const [riderId, setRiderId] = useState(null);
  const [members, setMembers] = useState([]);
  const [socketConnection, setSocketConnection] = useState(null);

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [isRestoring, setIsRestoring] = useState(true);

  const socketRef = useRef(null);
  useEffect(() => {
    if (mode !== "create" || destination.trim().length < 2 || selectedCreateDestination) { setCreateDestinationSuggestions([]); return; }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const url = "https://photon.komoot.io/api/?q=" + encodeURIComponent(destination.trim()) + "&limit=6&lang=en";
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json();
        setCreateDestinationSuggestions((data.features || []).map((feature) => {
          const p = feature.properties || {}, c = feature.geometry?.coordinates || [];
          return { name: p.name || p.city || p.street || "Place", address: [p.street,p.city,p.state,p.country].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join(", "), lat: Number(c[1]), lng: Number(c[0]) };
        }).filter((place) => Number.isFinite(place.lat) && Number.isFinite(place.lng)));
      } catch (error) { if (error.name !== "AbortError") setCreateDestinationSuggestions([]); }
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [mode, destination, selectedCreateDestination]);


  useEffect(() => {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (!token) return;
    fetch(`${API}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (response) => { if (!response.ok) throw new Error("Session expired"); return response.json(); })
      .then(({ user }) => {
        setAuthMode(null);
        setAccount(user); setRiderName(user.name || "");
        setEmergencyContactName(user.emergencyContactName || "");
        setEmergencyContactPhone(user.emergencyContactPhone || "");
        setProfileName(user.name || "");
        setBikeBrand(user.bikeBrand || "");
        setBikeModel(user.bikeModel || "");
        setBikeType(user.bikeType || "");
        setRidingExperience(user.ridingExperience || "");
      })
      .catch(() => localStorage.removeItem(AUTH_TOKEN_KEY));
  }, []);

  useEffect(() => {
    if (authMode !== "profile" || !account) return;
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    fetch(`${API}/api/auth/rides`, { headers: { Authorization: `Bearer ${token}` } })
      .then((response) => response.ok ? response.json() : { rides: [] })
      .then((data) => setAccountRides(data.rides || []))
      .catch(() => setAccountRides([]));
  }, [authMode, account]);

  useEffect(() => {
    if (!["login", "register"].includes(authMode) || !GOOGLE_CLIENT_ID) return;
    let script = document.querySelector('script[data-google-identity="true"]');
    const initialize = () => {
      if (!window.google?.accounts?.id) return;
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: async ({ credential }) => {
          setAuthBusy(true);
          try {
            const response = await fetch(`${API}/api/auth/google`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ credential }) });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || "Google sign-in failed.");
            acceptAccount(data);
          } catch (error) { setError(error.message); }
          finally { setAuthBusy(false); }
        },
      });
      const button = document.getElementById("google-signin-button");
      if (button) window.google.accounts.id.renderButton(button, { theme: "outline", size: "large", shape: "pill", text: "continue_with", width: 300 });
    };
    if (script) { initialize(); return; }
    script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true; script.defer = true; script.dataset.googleIdentity = "true";
    script.onload = initialize; document.head.appendChild(script);
  }, [authMode]);

  function acceptAccount(data) {
    localStorage.setItem(AUTH_TOKEN_KEY, data.token);
    setAccount(data.user); setRiderName(data.user.name || "");
    setEmergencyContactName(data.user.emergencyContactName || "");
    setEmergencyContactPhone(data.user.emergencyContactPhone || "");
    setProfileName(data.user.name || "");
    setBikeBrand(data.user.bikeBrand || "");
    setBikeModel(data.user.bikeModel || "");
    setBikeType(data.user.bikeType || "");
    setRidingExperience(data.user.ridingExperience || "");
    setAuthMode(null); setAuthPassword(""); setError("");
  }

  async function handleAccountSubmit(event) {
    event.preventDefault(); setError(""); setAuthBusy(true);
    try {
      const response = await fetch(`${API}/api/auth/${authMode}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: authEmail, password: authPassword, name: authName }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not authenticate.");
      acceptAccount(data);
    } catch (error) { setError(error.message); }
    finally { setAuthBusy(false); }
  }

  async function saveEmergencyContact(event) {
    event.preventDefault(); setAuthBusy(true);
    try {
      const token = localStorage.getItem(AUTH_TOKEN_KEY);
      const response = await fetch(`${API}/api/auth/emergency-contact`, {
        method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ emergencyContactName, emergencyContactPhone }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save contact.");
      setAccount(data.user); setAuthMode("profile"); setError("Emergency contact saved.");
    } catch (error) { setError(error.message); }
    finally { setAuthBusy(false); }
  }

  async function saveRiderProfile(event) {
    event.preventDefault(); setAuthBusy(true); setError("");
    try {
      const token = localStorage.getItem(AUTH_TOKEN_KEY);
      const response = await fetch(`${API}/api/auth/rider-profile`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: profileName, bikeBrand, bikeModel, bikeType, ridingExperience }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save rider profile.");
      setAccount(data.user);
      setRiderName(data.user.name || "");
      setAuthMode("rider-profile-summary");
      setError("");
    } catch (error) { setError(error.message); }
    finally { setAuthBusy(false); }
  }

  async function showAccountRideDetails(accountRide) {
    setSelectedHistoryRide(null);
    setHistoryDetailLoading(true);
    setError("");
    try {
      const response = await fetch(`${API}/api/rides/${encodeURIComponent(accountRide.rideCode)}/history`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load ride details.");
      setSelectedHistoryRide({ ...accountRide, details: data });
    } catch (err) {
      setError(err.message || "Could not load ride details.");
    } finally {
      setHistoryDetailLoading(false);
    }
  }

  async function openAccountRide(accountRide) {
    setError("");
    try {
      const token = localStorage.getItem(AUTH_TOKEN_KEY);
      if (!token || !accountRide?.rideCode || !accountRide?.riderId) {
        throw new Error("Could not find your saved rider session for this ride. Please sign in again.");
      }
      const response = await fetch(`${API}/api/rides/${encodeURIComponent(accountRide.rideCode)}`);
      const rideData = await response.json();
      if (!response.ok) throw new Error(rideData.error || "Could not open this ride.");
      const member = (rideData.members || []).find((item) => item.riderId === accountRide.riderId);
      if (!member || member.status === "left") throw new Error("Your rider session is no longer active for this ride.");
      localStorage.setItem(RIDE_SESSION_KEY, JSON.stringify({ rideCode: rideData.rideCode, riderId: accountRide.riderId }));
      setRide(rideData);
      setRiderId(accountRide.riderId);
      setMembers(rideData.members || []);
      setRiderName(member.name || account?.name || "");
      setAuthMode(null);
    } catch (err) {
      setError(err.message || "Could not open this ride.");
    }
  }

  function signOut() {
    localStorage.removeItem(AUTH_TOKEN_KEY); setAccount(null); setAuthMode("welcome"); setError("");
  }

  // RESTORE THE ACTIVE RIDE AFTER A PAGE REFRESH.
  useEffect(() => {
    let cancelled = false;

    async function restoreRideSession() {
      let savedSession;

      try {
        const rawSession = localStorage.getItem(RIDE_SESSION_KEY);
        if (!rawSession) {
          setIsRestoring(false);
          return;
        }

        savedSession = JSON.parse(rawSession);

        if (!savedSession?.rideCode || !savedSession?.riderId) {
          localStorage.removeItem(RIDE_SESSION_KEY);
          setIsRestoring(false);
          return;
        }

        const response = await fetch(
          `${API}/api/rides/${encodeURIComponent(savedSession.rideCode)}`
        );

        if (!response.ok) {
          throw new Error("This ride is no longer available.");
        }

        const restoredRide = await response.json();
        const restoredMember = (restoredRide.members || []).find(
          (member) => member.riderId === savedSession.riderId
        );

        if (!restoredMember || restoredMember.status === "left") {
          throw new Error("Your rider session is no longer active.");
        }

        if (cancelled) return;

        setRide(restoredRide);
        setRiderId(savedSession.riderId);
        setMembers(restoredRide.members || []);
        setRiderName(restoredMember.name || "");
        setError("");
      } catch (restoreError) {
        localStorage.removeItem(RIDE_SESSION_KEY);
        if (!cancelled) {
          setError(restoreError.message || "Could not restore your ride.");
        }
      } finally {
        if (!cancelled) setIsRestoring(false);
      }
    }

    restoreRideSession();

    return () => {
      cancelled = true;
    };
  }, []);

  // CONNECT TO RIDE SOCKET ROOM. This also reconnects the rider after refresh.
  useEffect(() => {
    if (!ride?.rideCode || !riderId) return;

    const connection = io(API, {
      transports: ["websocket", "polling"],
      auth: { token: localStorage.getItem(AUTH_TOKEN_KEY) || "" },
    });

    socketRef.current = connection;
    setSocketConnection(connection);

    connection.on("connect", () => {
      connection.emit("join_room", {
        rideCode: ride.rideCode,
        riderId,
      });
    });

    connection.on("ride_state", (updatedRide) => {
      if (!updatedRide) return;

      setRide(updatedRide);
      setMembers(updatedRide.members || []);
    });

    connection.on("join_error", (data) => {
      setError(data?.message || "Could not connect to this ride.");
    });

    connection.on("connect_error", () => {
      setError("Unable to connect to the ride server.");
    });

    return () => {
      connection.disconnect();

      if (socketRef.current === connection) {
        socketRef.current = null;
      }

      setSocketConnection((current) =>
        current === connection ? null : current
      );
    };
  }, [ride?.rideCode, riderId]);

  // CREATE RIDE
  async function handleCreateRide(e) {
    e.preventDefault();
    setError("");
    if (!account) { setAuthMode("welcome"); return; }

    if (!riderName.trim()) {
      setError("Enter your name.");
      return;
    }

    if (!destination.trim()) { setError("Choose your first destination before creating the ride."); return; }
    setLoading(true);
    try {
      const start = await new Promise((resolve, reject) => {
        if (!navigator.geolocation) return reject(new Error("Location is required to prepare the route. Enable GPS and try again."));
        navigator.geolocation.getCurrentPosition((position) => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }), () => reject(new Error("Allow location access so CONVOY can prepare the route from your current position.")), { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
      });
      let place = selectedCreateDestination;
      if (!place) {
        const searchResponse = await fetch("https://photon.komoot.io/api/?q=" + encodeURIComponent(destination.trim()) + "&limit=1&lang=en");
        const searchData = await searchResponse.json();
        const feature = searchData.features?.[0];
        if (!feature) throw new Error("Destination not found. Choose a result from the suggestions.");
        place = { name: feature.properties?.name || destination.trim(), address: [feature.properties?.city,feature.properties?.state,feature.properties?.country].filter(Boolean).join(", "), lat: Number(feature.geometry.coordinates[1]), lng: Number(feature.geometry.coordinates[0]) };
      }
      const routePoints = [start, place];
      const routeCoordinates = routePoints.map((point) => point.lng + "," + point.lat).join(";");
      const routeResponse = await fetch("https://router.project-osrm.org/route/v1/driving/" + routeCoordinates + "?overview=full&geometries=geojson");
      const routeData = await routeResponse.json();
      if (!routeResponse.ok || routeData.code !== "Ok" || !routeData.routes?.length) throw new Error("Could not calculate a driving route through the selected stops.");
      const bestRoute = routeData.routes[0];
      const route = bestRoute.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
      const destinationLabel = [place.name, place.address].filter(Boolean).join(", ");
      const navigation = { destination: place.name, destinationName: destinationLabel, destinationLat: place.lat, destinationLng: place.lng, route, stops: [], distance: Number((bestRoute.distance / 1000).toFixed(1)), duration: Math.ceil(bestRoute.duration / 60) };
      const response = await fetch(`${API}/api/rides`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(localStorage.getItem(AUTH_TOKEN_KEY) ? { Authorization: `Bearer ${localStorage.getItem(AUTH_TOKEN_KEY)}` } : {}),
        },
        body: JSON.stringify({
          name: rideName.trim() || "Weekend Ride",
          destination: destination.trim(),
          navigation,
          creatorName: riderName.trim(),
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Ride creation failed.");
      }

      if (!data.ride || !data.riderId) {
        throw new Error("The server did not return the ride details.");
      }
      if (!data.ride.navigation?.route?.length) {
        throw new Error("Ride created without navigation. Please enable location and create the ride again after the route is calculated.");
      }

      localStorage.setItem(
        RIDE_SESSION_KEY,
        JSON.stringify({
          rideCode: data.ride.rideCode,
          riderId: data.riderId,
        })
      );

      setRide(data.ride);
      setRiderId(data.riderId);
      setMembers(data.ride.members || []);
    } catch (err) {
      setError(err.message || "Unable to create ride.");
    } finally {
      setLoading(false);
    }
  }

  // JOIN EXISTING RIDE
  async function handleJoinRide(e) {
    e.preventDefault();
    setError("");

    if (!riderName.trim()) {
      setError("Enter your name.");
      return;
    }

    if (!rideCodeInput.trim()) {
      setError("Enter the ride code.");
      return;
    }

    setLoading(true);

    try {
      const code = rideCodeInput.trim().toUpperCase();

      const response = await fetch(
        `${API}/api/rides/${encodeURIComponent(code)}/join`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(localStorage.getItem(AUTH_TOKEN_KEY) ? { Authorization: `Bearer ${localStorage.getItem(AUTH_TOKEN_KEY)}` } : {}),
          },
          body: JSON.stringify({
            riderName: riderName.trim(),
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not join ride.");
      }

      if (!data.ride || !data.riderId) {
        throw new Error("The server did not return the joined ride details.");
      }

      localStorage.setItem(
        RIDE_SESSION_KEY,
        JSON.stringify({
          rideCode: data.ride.rideCode,
          riderId: data.riderId,
        })
      );

      setRide(data.ride);
      setRiderId(data.riderId);
      setMembers(data.ride.members || []);
    } catch (err) {
      setError(err.message || "Unable to join ride.");
    } finally {
      setLoading(false);
    }
  }

  // LEAVE RIDE
  function handleLeaveRide() {
    if (socketRef.current) {
      socketRef.current.emit("leave_ride");
      socketRef.current.disconnect();
      socketRef.current = null;
    }

    localStorage.removeItem(RIDE_SESSION_KEY);
    setSocketConnection(null);
    setRide(null);
    setRiderId(null);
    setMembers([]);
    setRideCodeInput("");
    setError("");
    setMode(null);
  }

  const currentMember = members.find(
    (member) => member.riderId === riderId
  );
  useEffect(() => {
    if (currentMember?.status === "left") handleLeaveRide();
  }, [currentMember?.status]);

  // Avoid briefly showing the home page while checking a saved ride.
  if (isRestoring) {
    return (
      <main className="app" style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
        <p>Restoring your CONVOY ride...</p>
      </main>
    );
  }

  // DASHBOARD
  if (ride && riderId) {
    return (
      <RideDashboard
        ride={{
          ...ride,
          members,
          riderName: currentMember?.name || riderName,
        }}
        currentRiderId={riderId}
        socket={socketConnection}
        onLeave={handleLeaveRide}
      />
    );
  }

  // ORIGINAL CONVOY HOME PAGE
  return (
    <main className="app">
      <nav className="navbar">
        <div className="brand">
          <span className="brand-mark">◉</span>
          CONVOY
        </div>

        <div className="nav-actions">
          {account ? <>
            <button className="account-link" onClick={() => setAuthMode("profile")}>My Rides</button>
            <button className="account-chip" onClick={() => { setAuthMode("rider-profile-summary"); setError(""); }}>{account.name}</button>
            <button className="nav-button" onClick={signOut}>Sign out</button>
          </> : <button className="account-link" onClick={() => setAuthMode("login")}>Sign in</button>}
          <button className="nav-button" onClick={() => { if (!account) { setAuthMode("welcome"); return; } setMode("create"); setError(""); }}>Start a Ride →</button>
        </div>
      </nav>


      {authMode && (
        <div className={`account-modal-backdrop ${authMode === "welcome" ? "welcome-backdrop" : ""} ${["login", "register"].includes(authMode) ? "auth-screen-backdrop" : ""}`}>
          <section className={`account-modal ${authMode === "welcome" ? "welcome-modal" : ""} ${["login", "register"].includes(authMode) ? "auth-screen-card" : ""}`}>
            {authMode !== "welcome" && <button className="close-button" onClick={() => { setAuthMode(null); setError(""); }}>×</button>}
            {authMode === "welcome" ? <div className="welcome-content">
              <div className="welcome-symbol">◉</div>
              <p className="welcome-kicker">THE ROAD, SHARED</p>
              <h1>Good rides.<br/><span>Better together.</span></h1>
              <p className="welcome-copy">Bring your people along. Keep your crew connected from the first mile to the last.</p>
              <button className="submit-button welcome-primary" onClick={() => { setAuthMode("register"); setError(""); }}>Create your account <span>→</span></button>
              <button className="welcome-secondary" onClick={() => { setAuthMode("login"); setError(""); }}>Already have an account? <strong>Sign in</strong></button>
              <div className="welcome-footnote"><span>⌁</span> Made for the journey</div>
            </div> : ["profile", "emergency-contact", "rider-profile", "rider-profile-summary"].includes(authMode) ? <>
              {authMode === "profile" ? <>
                <h2>My Rides</h2><p>{account?.email}</p>
                <div className="account-history">
                  <h3>Recent rides</h3>
                  {accountRides.length ? accountRides.map((ride) => <button type="button" className="account-history-row account-history-button" key={ride.rideCode} onClick={() => showAccountRideDetails(ride)} aria-label={`View details for ${ride.name}`}>
                    <div><strong>{ride.name}</strong><small>{ride.destination || "Destination not set"} · {ride.role}</small></div>
                    <span>{ride.status} · Details →</span>
                  </button>) : <p>Your account-linked rides will appear here.</p>}
                </div>
                {historyDetailLoading && <p>Loading ride details…</p>}
                {selectedHistoryRide?.details && (() => {
                  const detailRide = selectedHistoryRide.details;
                  const startAt = detailRide.startedAt || selectedHistoryRide.startedAt;
                  const endAt = detailRide.endedAt || selectedHistoryRide.endedAt;
                  const durationMs = startAt ? Math.max(0, (endAt || Date.now()) - startAt - (detailRide.totalPausedMs || 0)) : null;
                  const durationText = durationMs == null ? "Not recorded" : `${Math.floor(durationMs / 3600000)}h ${Math.floor((durationMs % 3600000) / 60000)}m`;
                  const crew = detailRide.members || [];
                  const events = detailRide.events || [];
                  return <section className="account-history-detail">
                    <h3>{detailRide.name || selectedHistoryRide.name} · Ride details</h3>
                    <p><strong>Ride code:</strong> {detailRide.rideCode}</p>
                    <p><strong>Destination:</strong> {detailRide.destination || "Not set"}</p>
                    <p><strong>Status:</strong> {detailRide.status}</p>
                    <p><strong>Started:</strong> {startAt ? new Date(startAt).toLocaleString() : "Not recorded"}</p>
                    <p><strong>Ended:</strong> {endAt ? new Date(endAt).toLocaleString() : "Still active / not recorded"}</p>
                    <p><strong>Duration:</strong> {durationText}</p>
                    <p><strong>Distance travelled:</strong> {detailRide.distanceTravelledKm != null ? `${detailRide.distanceTravelledKm} km (GPS estimate)` : "Not recorded"}</p>\n                    <p><strong>Planned route:</strong> {detailRide.navigation?.distance != null ? `${detailRide.navigation.distance} km` : "Not recorded"}</p>
                    <p className="account-history-note">GPS distance is an estimate from recorded location points; long gaps and large jumps are skipped.</p>
                    <h4>Crew timeline</h4>
                    {crew.length ? crew.map((member) => <p key={member.riderId}><strong>{member.name}</strong> · joined {member.joinedAt ? new Date(member.joinedAt).toLocaleString() : "time not recorded"}{member.leftAt ? ` · left ${new Date(member.leftAt).toLocaleString()}` : member.status === "left" ? " · left (time not recorded)" : " · still in ride"}{member.status === "left" && member.lastKnownLocation ? ` · last GPS: ${member.lastKnownLocation.lat.toFixed(5)}, ${member.lastKnownLocation.lng.toFixed(5)}` : ""}</p>) : <p>No crew details recorded.</p>}
                    <h4>Ride activity</h4>
                    {events.length ? events.map((event) => <p key={event.id || `${event.eventType}-${event.createdAt}`}>{event.createdAt ? new Date(event.createdAt).toLocaleString() : "Time not recorded"} · {event.message}</p>) : <p>No activity timeline recorded.</p>}
                    {["waiting", "active", "paused"].includes(detailRide.status) && <button type="button" className="submit-button" onClick={() => openAccountRide(selectedHistoryRide)}>Rejoin this ride</button>}
                    <button type="button" className="auth-switch" onClick={() => setSelectedHistoryRide(null)}>Close details</button>
                  </section>;
                })()}
                <button type="button" className="submit-button" onClick={() => { setAuthMode("rider-profile-summary"); setError(""); }}>Rider Profile</button>
                <button type="button" className="submit-button" onClick={() => { setAuthMode("emergency-contact"); setError(""); }}>Emergency Contact</button>
              </> : authMode === "rider-profile-summary" ? <>
                <h2>Rider Profile</h2>
                <p>Your rider details, ready for the next ride.</p>
                <div className="rider-profile-summary">
                  <div className="rider-profile-summary-heading">
                    <span className="rider-profile-avatar">{(account?.name || "R").trim().charAt(0).toUpperCase()}</span>
                    <div><strong>{account?.name || "Rider"}</strong><small>{account?.email || ""}</small></div>
                  </div>
                  <div className="rider-profile-details">
                    <div><span>Bike</span><strong>{[account?.bikeBrand, account?.bikeModel].filter(Boolean).join(" ") || "Not added yet"}</strong></div>
                    <div><span>Bike type</span><strong>{account?.bikeType || "Not set"}</strong></div>
                    <div><span>Riding experience</span><strong>{account?.ridingExperience || "Not set"}</strong></div>
                  </div>
                </div>
                <button type="button" className="submit-button" onClick={() => {
                  setProfileName(account?.name || "");
                  setBikeBrand(account?.bikeBrand || "");
                  setBikeModel(account?.bikeModel || "");
                  setBikeType(account?.bikeType || "");
                  setRidingExperience(account?.ridingExperience || "");
                  setAuthMode("rider-profile");
                  setError("");
                }}>Update profile</button>
                <button type="button" className="auth-switch" onClick={() => { setAuthMode("profile"); setError(""); }}>Back to My Rides</button>
              </> : authMode === "rider-profile" ? <>
                <h2>Update Rider Profile</h2>
                <p>Add your bike details so your crew can recognize you on the ride.</p>
                <form onSubmit={saveRiderProfile}>
                  <label>Display name</label>
                  <input value={profileName} onChange={(event) => setProfileName(event.target.value)} autoComplete="name" required minLength={2} maxLength={80} />
                  <label>Bike brand</label>
                  <input value={bikeBrand} onChange={(event) => setBikeBrand(event.target.value)} placeholder="e.g. Royal Enfield" maxLength={60} />
                  <label>Bike model</label>
                  <input value={bikeModel} onChange={(event) => setBikeModel(event.target.value)} placeholder="e.g. Himalayan 450" maxLength={80} />
                  <label>Bike type</label>
                  <div className="profile-select-wrap" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setBikeTypeOpen(false); }}>
                    <button
                      type="button"
                      className={`profile-select-trigger ${bikeTypeOpen ? "is-open" : ""}`}
                      aria-haspopup="listbox"
                      aria-expanded={bikeTypeOpen}
                      onClick={() => setBikeTypeOpen((open) => !open)}
                      onKeyDown={(event) => { if (event.key === "Escape") setBikeTypeOpen(false); if (event.key === "ArrowDown") { event.preventDefault(); setBikeTypeOpen(true); } }}
                    >
                      <span className={bikeType ? "" : "placeholder"}>{bikeType || "Choose bike type (optional)"}</span>
                      <span className="profile-select-chevron" aria-hidden="true">⌄</span>
                    </button>
                    {bikeTypeOpen && (
                      <div className="profile-select-menu" role="listbox" aria-label="Bike type">
                        {["Sport", "Cruiser", "Touring", "Adventure", "Commuter", "Other"].map((type) => (
                          <button
                            type="button"
                            role="option"
                            aria-selected={bikeType === type}
                            className={`profile-select-option ${bikeType === type ? "selected" : ""}`}
                            key={type}
                            onClick={() => { setBikeType(type); setBikeTypeOpen(false); }}
                          >
                            <span>{type}</span>
                            {bikeType === type && <span className="profile-select-check" aria-hidden="true">✓</span>}
                          </button>
                        ))}
                        <button type="button" className="profile-select-clear" onClick={() => { setBikeType(""); setBikeTypeOpen(false); }}>Clear selection</button>
                      </div>
                    )}
                  </div>
                  <label>Riding experience</label>
                  <div className="profile-select-wrap" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setExperienceOpen(false); }}>
                    <button type="button" className={`profile-select-trigger ${experienceOpen ? "is-open" : ""}`}
                      aria-haspopup="listbox" aria-expanded={experienceOpen}
                      onClick={() => setExperienceOpen((open) => !open)}
                      onKeyDown={(event) => { if (event.key === "Escape") setExperienceOpen(false); if (event.key === "ArrowDown") { event.preventDefault(); setExperienceOpen(true); } }}>
                      <span className={ridingExperience ? "" : "placeholder"}>{ridingExperience || "Choose experience (optional)"}</span>
                      <span className="profile-select-chevron" aria-hidden="true">⌄</span>
                    </button>
                    {experienceOpen && <div className="profile-select-menu" role="listbox" aria-label="Riding experience">
                      {["Beginner", "Intermediate", "Experienced"].map((level) => <button type="button" role="option" aria-selected={ridingExperience === level} className={`profile-select-option ${ridingExperience === level ? "selected" : ""}`} key={level} onClick={() => { setRidingExperience(level); setExperienceOpen(false); }}><span>{level}</span>{ridingExperience === level && <span className="profile-select-check" aria-hidden="true">✓</span>}</button>)}
                      <button type="button" className="profile-select-clear" onClick={() => { setRidingExperience(""); setExperienceOpen(false); }}>Clear selection</button>
                    </div>}
                  </div>
                  <button className="submit-button" disabled={authBusy}>{authBusy ? "Saving..." : "Save changes"}</button>
                </form>
                <button type="button" className="auth-switch" onClick={() => { setAuthMode("rider-profile-summary"); setError(""); }}>Back to profile</button>
              </> : <>
                <h2>Emergency Contact</h2>
                <p>Keep someone you trust listed for your rides.</p>
                <form onSubmit={saveEmergencyContact}>
                  <label>Emergency contact name</label>
                  <input value={emergencyContactName} onChange={(event) => setEmergencyContactName(event.target.value)} placeholder="Contact person" />
                  <label>Emergency contact phone</label>
                  <input value={emergencyContactPhone} onChange={(event) => setEmergencyContactPhone(event.target.value)} placeholder="+91..." />
                  <button className="submit-button" disabled={authBusy}>{authBusy ? "Saving..." : "Save contact"}</button>
                </form>
                <button type="button" className="auth-switch" onClick={() => { setAuthMode("profile"); setError(""); }}>Back to My Rides</button>
              </>}
            </> : <>
              <h2>{authMode === "register" ? "Create your account" : "Welcome back"}</h2>
              <p>{authMode === "register" ? "Set up your account and bring your crew along." : "Sign in to pick up where your crew left off."}</p>
              <div id="google-signin-button" className="google-signin-button" />
              {!GOOGLE_CLIENT_ID && <p className="google-setup-note">Google sign-in will appear once the Google client ID is configured.</p>}
              <div className="auth-divider"><span>OR CONTINUE WITH EMAIL</span></div>
              <form onSubmit={handleAccountSubmit}>
                {authMode === "register" && <><label>Your name</label><input value={authName} onChange={(event) => setAuthName(event.target.value)} autoComplete="name" required /></>}
                <label>Email address</label><input type="email" value={authEmail} onChange={(event) => setAuthEmail(event.target.value)} autoComplete="email" required />
                <label>Password</label><input type="password" value={authPassword} onChange={(event) => setAuthPassword(event.target.value)} minLength={8} autoComplete={authMode === "register" ? "new-password" : "current-password"} required />
                <button className="submit-button" disabled={authBusy}>{authBusy ? "Please wait..." : authMode === "register" ? "Create account" : "Sign in"}</button>
              </form>
              <button className="auth-switch" onClick={() => { setAuthMode(authMode === "register" ? "login" : "register"); setError(""); }}>{authMode === "register" ? "Already have an account? Sign in" : "New to CONVOY? Create an account"}</button>
            </>}
            {error && <p className="entry-error">{error}</p>}
          </section>
        </div>
      )}

      <div className="container">
        <section className="hero">
          <div className="eyebrow">
            GROUP RIDES. CONNECTED JOURNEYS.
          </div>

          <h1>
            Ride together.
            <br />
            <span>Stay together.</span>
          </h1>

          <p className="hero-description">
            Every journey is better together.
            <br className="desktop-break" />
            Keep your riding crew connected, track everyone's
            location and enjoy the road without losing sight
            of your group.
          </p>
        </section>

        <div className="road-scene" aria-hidden="true">
          <svg viewBox="0 0 620 300" role="presentation">
            <path className="scene-mountain scene-mountain-back" d="M0 190 95 72 157 142 250 28 365 170 445 92 620 210V300H0Z" />
            <path className="scene-mountain scene-mountain-front" d="M0 230 125 125 220 205 355 90 490 218 560 158 620 205V300H0Z" />
            <path className="scene-road-edge" d="M245 300C275 245 205 214 278 175S402 116 350 0H485C530 118 418 165 348 206S410 252 390 300Z" />
            <path className="scene-road" d="M285 300C315 245 245 214 318 175S442 116 390 0H445C497 118 467 155 373 206S450 252 430 300Z" />
            <path className="scene-road-line" d="M357 300C387 245 317 214 390 175S514 116 462 0" />
            <g className="scene-bike" transform="translate(92 196)">
              <circle cx="22" cy="42" r="17" />
              <circle cx="94" cy="42" r="17" />
              <path d="M22 42 43 12 66 42 22 42 51 42 72 13 94 42 66 42 58 19 43 12 36 0 56 0" />
              <path d="M68 13h20l8 8M39 12h-12M51 42l9-28" />
            </g>
          </svg>
        </div>

        <section className="ride-options">
          <button
            type="button"
            className="ride-card create-card"
            onClick={() => {
              setError("");
              if (!account) {
                setAuthMode("welcome");
                return;
              }
              setMode("create");
            }}
          >
            <div className="card-icon">＋</div>

            <div>
              <h2>Create a Ride</h2>
              <p>
                Start a new journey and invite your friends
                to join your convoy.
              </p>
            </div>

            <div className="arrow">→</div>
          </button>

          <button
            type="button"
            className="ride-card join-card"
            onClick={() => {
              setMode("join");
              setError("");
            }}
          >
            <div className="card-icon">↗</div>

            <div>
              <h2>Join a Ride</h2>
              <p>
                Already have a ride code? Join your friends
                and stay connected.
              </p>
            </div>

            <div className="arrow">→</div>
          </button>
        </section>

        {mode && (
          <section className="form-panel">
            <button
              type="button"
              className="close-button"
              onClick={() => {
                setMode(null);
                setError("");
              }}
            >
              ×
            </button>

            <h2>
              {mode === "create" ? "Create your ride" : "Join your convoy"}
            </h2>

            <p>
              {mode === "create"
                ? "Set up your journey and invite your crew."
                : "Enter your details to join an existing ride."}
            </p>

            <form
              onSubmit={
                mode === "create"
                  ? handleCreateRide
                  : handleJoinRide
              }
            >
              <label>Your name</label>

              <input
                value={riderName}
                onChange={(e) => setRiderName(e.target.value)}
                placeholder="Enter your name"
                required
              />

              {mode === "create" ? (
                <>
                  <label>Ride name</label>

                  <input
                    value={rideName}
                    onChange={(e) => setRideName(e.target.value)}
                    placeholder="Weekend Ride"
                  />

                  <label>First destination</label>
                  <div className="create-destination-field">
                    <input value={destination} onChange={(e) => { setDestination(e.target.value); setSelectedCreateDestination(null); }} placeholder="Search city, place or address" autoComplete="off" required />
                    {createDestinationSuggestions.length > 0 && !selectedCreateDestination && (
                      <div className="create-destination-results">
                        {createDestinationSuggestions.map((place) => (
                          <button type="button" key={String(place.lat) + "-" + String(place.lng)} onClick={() => { setDestination(place.name); setSelectedCreateDestination(place); setCreateDestinationSuggestions([]); }}>
                            <strong>{place.name}</strong><small>{place.address}</small>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <p className="create-route-hint">Your current GPS location and final destination prepare the shared route before the ride is created.</p>

                  <button
                    type="submit"
                    className="submit-button"
                    disabled={loading}
                  >
                    {loading ? "Creating..." : "Create Ride →"}
                  </button>
                </>
              ) : (
                <>
                  <label>Ride code</label>

                  <input
                    value={rideCodeInput}
                    onChange={(e) =>
                      setRideCodeInput(e.target.value.toUpperCase())
                    }
                    placeholder="Enter your friend's ride code"
                    required
                  />

                  <button
                    type="submit"
                    className="submit-button"
                    disabled={loading}
                  >
                    {loading ? "Joining..." : "Join Ride →"}
                  </button>
                </>
              )}
            </form>

            {error && (
              <p className="entry-error">{error}</p>
            )}
          </section>
        )}

        <section className="features">
          <div className="feature">
            <div className="feature-icon">◎</div>
            <div>
              <h3>Live Location Tracking</h3>
              <p>See where every rider is on the map in real time.</p>
            </div>
          </div>

          <div className="feature">
            <div className="feature-icon">⌖</div>
            <div>
              <h3>Stay Connected</h3>
              <p>Get notified when someone falls behind the group.</p>
            </div>
          </div>

          <div className="feature">
            <div className="feature-icon">↗</div>
            <div>
              <h3>Ride as One</h3>
              <p>Share journeys and keep your entire crew together.</p>
            </div>
          </div>
        </section>

        <footer>MADE FOR THE JOURNEY · CONVOY</footer>
      </div>
    </main>
  );
}
