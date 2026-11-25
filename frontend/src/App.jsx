import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import RideDashboard from "./RideDashboard";
import "./App.css";

const API = "http://localhost:4000";
const RIDE_SESSION_KEY = "convoy.activeRide";
const AUTH_TOKEN_KEY = "convoy.authToken";
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";

export default function App() {
  const [mode, setMode] = useState(null);
  const [authMode, setAuthMode] = useState(null);
  const [account, setAccount] = useState(null);
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authName, setAuthName] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [emergencyContactName, setEmergencyContactName] = useState("");
  const [emergencyContactPhone, setEmergencyContactPhone] = useState("");
  const [accountRides, setAccountRides] = useState([]);

  const [riderName, setRiderName] = useState("");
  const [rideName, setRideName] = useState("Weekend Ride");
  const [destination, setDestination] = useState("");
  const [stopInputs, setStopInputs] = useState([]);
  const [stopSuggestions, setStopSuggestions] = useState([]);
  const [selectedStops, setSelectedStops] = useState([]);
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
    if (mode !== "create" || stopInputs.length === 0) { setStopSuggestions([]); return; }
    const controllers = [];
    const timers = [];
    stopInputs.forEach((query, index) => {
      if (query.trim().length < 2 || selectedStops[index]?.query === query.trim()) return;
      const controller = new AbortController();
      controllers.push(controller);
      timers.push(setTimeout(async () => {
        try {
          const response = await fetch("https://photon.komoot.io/api/?q=" + encodeURIComponent(query.trim()) + "&limit=5&lang=en", { signal: controller.signal });
          if (!response.ok) return;
          const data = await response.json();
          const results = (data.features || []).map((feature) => {
            const p = feature.properties || {}, c = feature.geometry?.coordinates || [];
            return { name: p.name || p.city || p.street || "Place", address: [p.street,p.city,p.state,p.country].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join(", "), lat: Number(c[1]), lng: Number(c[0]), query: query.trim() };
          }).filter((place) => Number.isFinite(place.lat) && Number.isFinite(place.lng));
          setStopSuggestions((current) => { const next = [...current]; next[index] = results; return next; });
        } catch (error) { if (error.name !== "AbortError") setStopSuggestions((current) => { const next = [...current]; next[index] = []; return next; }); }
      }, 300));
    });
    return () => { timers.forEach(clearTimeout); controllers.forEach((controller) => controller.abort()); };
  }, [mode, stopInputs, selectedStops]);

  useEffect(() => {
    const token = sessionStorage.getItem(AUTH_TOKEN_KEY);
    if (!token) return;
    fetch(`${API}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async (response) => { if (!response.ok) throw new Error("Session expired"); return response.json(); })
      .then(({ user }) => {
        setAccount(user); setRiderName(user.name || "");
        setEmergencyContactName(user.emergencyContactName || "");
        setEmergencyContactPhone(user.emergencyContactPhone || "");
      })
      .catch(() => sessionStorage.removeItem(AUTH_TOKEN_KEY));
  }, []);

  useEffect(() => {
    if (authMode !== "profile" || !account) return;
    const token = sessionStorage.getItem(AUTH_TOKEN_KEY);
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
    sessionStorage.setItem(AUTH_TOKEN_KEY, data.token);
    setAccount(data.user); setRiderName(data.user.name || "");
    setEmergencyContactName(data.user.emergencyContactName || "");
    setEmergencyContactPhone(data.user.emergencyContactPhone || "");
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
      const token = sessionStorage.getItem(AUTH_TOKEN_KEY);
      const response = await fetch(`${API}/api/auth/emergency-contact`, {
        method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ emergencyContactName, emergencyContactPhone }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save contact.");
      setAccount(data.user); setAuthMode(null); setError("Emergency contact saved.");
    } catch (error) { setError(error.message); }
    finally { setAuthBusy(false); }
  }

  function signOut() {
    sessionStorage.removeItem(AUTH_TOKEN_KEY); setAccount(null); setAuthMode(null); setError("");
  }

  // RESTORE THE ACTIVE RIDE AFTER A PAGE REFRESH.
  useEffect(() => {
    let cancelled = false;

    async function restoreRideSession() {
      let savedSession;

      try {
        const rawSession = sessionStorage.getItem(RIDE_SESSION_KEY);
        if (!rawSession) {
          setIsRestoring(false);
          return;
        }

        savedSession = JSON.parse(rawSession);

        if (!savedSession?.rideCode || !savedSession?.riderId) {
          sessionStorage.removeItem(RIDE_SESSION_KEY);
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
        sessionStorage.removeItem(RIDE_SESSION_KEY);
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
      auth: { token: sessionStorage.getItem(AUTH_TOKEN_KEY) || "" },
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
      const resolvedStops = [];
      for (let index = 0; index < stopInputs.length; index += 1) {
        if (!stopInputs[index].trim()) continue;
        const selected = selectedStops[index];
        if (!selected || selected.query !== stopInputs[index].trim()) {
          throw new Error("Choose a search result for Stop " + (index + 1) + " before creating the ride.");
        }
        resolvedStops.push({ name: selected.name, address: selected.address, lat: selected.lat, lng: selected.lng });
      }

      const routePoints = [start, ...resolvedStops, place];
      const routeCoordinates = routePoints.map((point) => point.lng + "," + point.lat).join(";");
      const routeResponse = await fetch("https://router.project-osrm.org/route/v1/driving/" + routeCoordinates + "?overview=full&geometries=geojson");
      const routeData = await routeResponse.json();
      if (!routeResponse.ok || routeData.code !== "Ok" || !routeData.routes?.length) throw new Error("Could not calculate a driving route through the selected stops.");
      const bestRoute = routeData.routes[0];
      const route = bestRoute.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
      const destinationLabel = [place.name, place.address].filter(Boolean).join(", ");
      const navigation = { destination: place.name, destinationName: destinationLabel, destinationLat: place.lat, destinationLng: place.lng, route, stops: resolvedStops, distance: Number((bestRoute.distance / 1000).toFixed(1)), duration: Math.ceil(bestRoute.duration / 60) };
      const response = await fetch(`${API}/api/rides`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(sessionStorage.getItem(AUTH_TOKEN_KEY) ? { Authorization: `Bearer ${sessionStorage.getItem(AUTH_TOKEN_KEY)}` } : {}),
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

      sessionStorage.setItem(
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
            ...(sessionStorage.getItem(AUTH_TOKEN_KEY) ? { Authorization: `Bearer ${sessionStorage.getItem(AUTH_TOKEN_KEY)}` } : {}),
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

      sessionStorage.setItem(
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

    sessionStorage.removeItem(RIDE_SESSION_KEY);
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
          {account ? <><button className="account-chip" onClick={() => setAuthMode("profile")}>{account.name}</button><button className="nav-button" onClick={signOut}>Sign out</button></> : <button className="account-link" onClick={() => setAuthMode("login")}>Sign in</button>}
          <button className="nav-button" onClick={() => { setMode("create"); setError(""); }}>Start a Ride →</button>
        </div>
      </nav>


      {authMode && (
        <div className="account-modal-backdrop">
          <section className="account-modal">
            <button className="close-button" onClick={() => { setAuthMode(null); setError(""); }}>×</button>
            {authMode === "profile" ? <>
              <h2>Your CONVOY account</h2><p>{account?.email}</p>
              <div className="account-history">
                <h3>Recent rides</h3>
                {accountRides.length ? accountRides.map((ride) => <div className="account-history-row" key={ride.rideCode}>
                  <div><strong>{ride.name}</strong><small>{ride.destination || "Destination not set"} · {ride.role}</small></div>
                  <span>{ride.status}</span>
                </div>) : <p>Your account-linked rides will appear here.</p>}
              </div>
              <form onSubmit={saveEmergencyContact}>
                <label>Emergency contact name</label>
                <input value={emergencyContactName} onChange={(event) => setEmergencyContactName(event.target.value)} placeholder="Contact person" />
                <label>Emergency contact phone</label>
                <input value={emergencyContactPhone} onChange={(event) => setEmergencyContactPhone(event.target.value)} placeholder="+91..." />
                <button className="submit-button" disabled={authBusy}>{authBusy ? "Saving..." : "Save contact"}</button>
              </form>
            </> : <>
              <h2>{authMode === "register" ? "Create your account" : "Welcome back"}</h2>
              <p>Sign in to link your rides and crew history to your account.</p>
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

        <section className="ride-options">
          <button
            type="button"
            className="ride-card create-card"
            onClick={() => {
              setMode("create");
              setError("");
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
                  <div className="create-stops">
                    <div className="create-stops-heading">
                      <div>
                        <strong>Stops along the way</strong>
                        <small>Optional · add up to 5 stops in route order</small>
                      </div>
                      <button type="button" className="add-stop-button" disabled={stopInputs.length >= 5} onClick={() => { setStopInputs((current) => [...current, ""]); setSelectedStops((current) => [...current, null]); setStopSuggestions((current) => [...current, []]); }}>+ Add stop</button>
                    </div>
                    {stopInputs.map((stop, index) => (
                      <div className="create-stop-row" key={index}>
                        <label htmlFor={"ride-stop-" + index}>Stop {index + 1}</label>
                        <div className="create-destination-field">
                          <input id={"ride-stop-" + index} value={stop} autoComplete="off" onChange={(event) => {
                            const value = event.target.value;
                            setStopInputs((current) => current.map((text, stopIndex) => stopIndex === index ? value : text));
                            setSelectedStops((current) => current.map((place, stopIndex) => stopIndex === index ? null : place));
                            setStopSuggestions((current) => { const next = [...current]; next[index] = []; return next; });
                          }} placeholder="Search a place or address" />
                          {(stopSuggestions[index] || []).length > 0 && !selectedStops[index] && (
                            <div className="create-destination-results">
                              {(stopSuggestions[index] || []).map((place) => (
                                <button type="button" key={String(place.lat) + "-" + String(place.lng)} onClick={() => {
                                  setStopInputs((current) => current.map((text, stopIndex) => stopIndex === index ? place.name : text));
                                  setSelectedStops((current) => { const next = [...current]; next[index] = { ...place, query: place.name }; return next; });
                                  setStopSuggestions((current) => { const next = [...current]; next[index] = []; return next; });
                                }}>
                                  <strong>{place.name}</strong><small>{place.address}</small>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <button type="button" className="remove-stop-button" aria-label={"Remove stop " + (index + 1)} onClick={() => {
                          setStopInputs((current) => current.filter((_, stopIndex) => stopIndex !== index));
                          setSelectedStops((current) => current.filter((_, stopIndex) => stopIndex !== index));
                          setStopSuggestions((current) => current.filter((_, stopIndex) => stopIndex !== index));
                        }}>Remove</button>
                      </div>
                    ))}
                  </div>
                  <p className="create-route-hint">Your current GPS location, stops in the order shown, and final destination prepare the shared route before the ride is created.</p>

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
