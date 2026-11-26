
import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import RideDashboard from "./RideDashboard";
import "./App.css";

const API = "https://convoy-app-lzd3.onrender.com";
const HISTORY_KEY = "convoy.myRides.v1";
const ACTIVE_RIDE_KEY = "convoy.activeRide.v1";

function readActiveRide() {
  try { return JSON.parse(localStorage.getItem(ACTIVE_RIDE_KEY) || "null"); }
  catch { return null; }
}

function readRideHistory() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]"); }
  catch { return []; }
}

function rememberRide(ride, riderId, riderName) {
  const history = readRideHistory();
  const entry = {
    rideCode: ride.rideCode,
    name: ride.name || "Untitled ride",
    destination: ride.destination || "Destination not set",
    riderId,
    riderName,
    savedAt: new Date().toISOString(),
    memberCount: (ride.members || []).filter((member) => member.status !== "left").length,
  };
  const next = [entry, ...history.filter((item) => item.rideCode !== entry.rideCode)].slice(0, 20);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  return next;
}

export default function App() {
  const [mode, setMode] = useState(null);
  const [showMyRides, setShowMyRides] = useState(false);
  const [rideHistory, setRideHistory] = useState(readRideHistory);
  const [expandedRide, setExpandedRide] = useState(null);

  const [riderName, setRiderName] = useState(() => readActiveRide()?.riderName || "");
  const [rideName, setRideName] = useState("Weekend Ride");
  const [destination, setDestination] = useState("");
  const [rideCodeInput, setRideCodeInput] = useState("");

  const [ride, setRide] = useState(() => readActiveRide()?.ride || null);
  const [riderId, setRiderId] = useState(() => readActiveRide()?.riderId || null);
  const [members, setMembers] = useState([]);
  const [socketConnection, setSocketConnection] = useState(null);

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const socketRef = useRef(null);

  useEffect(() => {
    if (ride && riderId) {
      localStorage.setItem(ACTIVE_RIDE_KEY, JSON.stringify({ ride, riderId, riderName }));
    } else {
      localStorage.removeItem(ACTIVE_RIDE_KEY);
    }
  }, [ride, riderId, riderName]);

  // CONNECT TO RIDE SOCKET ROOM
  useEffect(() => {
    if (!ride?.rideCode || !riderId) return;

    const connection = io(API, {
      transports: ["websocket", "polling"],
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

    setLoading(true);

    try {
      const response = await fetch(`${API}/api/rides`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: rideName.trim() || "Weekend Ride",
          destination: destination.trim(),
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

      setRide(data.ride);
      setRiderId(data.riderId);
      setMembers(data.ride.members || []);\n      setRideHistory(rememberRide(data.ride, data.riderId, riderName.trim()));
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

      setRide(data.ride);
      setRiderId(data.riderId);
      setMembers(data.ride.members || []);
      setRideHistory(rememberRide(data.ride, data.riderId, riderName.trim()));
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
          <button className="nav-link" onClick={() => { setShowMyRides((value) => !value); setMode(null); }}>
            {showMyRides ? "Home" : `My Rides${rideHistory.length ? ` · ${rideHistory.length}` : ""}`}
          </button>
        <button
          className="nav-button"
          onClick={() => {
            setMode("create");
            setShowMyRides(false);
            setError("");
          }}
        >
          Start a Ride →
        </button>
        </div>
      </nav>

      <div className="container">
        {showMyRides ? (
          <section className="my-rides-page">
            <div className="eyebrow">YOUR JOURNEYS</div>
            <h1 className="page-title">My <span>Rides.</span></h1>
            <p className="hero-description">Your recently created and joined convoys, all in one place.</p>
            {rideHistory.length === 0 ? (
              <div className="empty-rides"><h2>No rides saved yet</h2><p>Create a ride or join your friends with a ride code. Your rides will appear here.</p></div>
            ) : (
              <div className="saved-rides-list">
                {rideHistory.map((item) => (
                  <article className="saved-ride" key={item.rideCode}>
                    <div className="saved-ride-top"><div className="saved-ride-icon">↗</div><div className="saved-ride-heading"><h2>{item.name}</h2><p>{item.destination || "Destination not set"}</p></div><span className="ride-code-chip">{item.rideCode}</span></div>
                    <div className="saved-ride-meta"><span><strong>{item.memberCount || 1}</strong> riders at last save</span><span>Saved {new Date(item.savedAt).toLocaleDateString()}</span></div>
                    {expandedRide === item.rideCode && <div className="saved-ride-details"><div><small>RIDE CODE</small><strong>{item.rideCode}</strong></div><div><small>CREATED / JOINED AS</small><strong>{item.riderName}</strong></div><div><small>DESTINATION</small><strong>{item.destination || "Not set yet"}</strong></div><p>Ride history is saved in this browser. Use the ride code to rejoin when the ride server is running.</p><button className="submit-button" onClick={() => { setRideCodeInput(item.rideCode); setRiderName(item.riderName || ""); setMode("join"); setShowMyRides(false); setError(""); }}>Rejoin with this code →</button></div>}
                    <button className="saved-ride-toggle" onClick={() => setExpandedRide((current) => current === item.rideCode ? null : item.rideCode)}>{expandedRide === item.rideCode ? "Hide details ↑" : "View ride details →"}</button>
                  </article>
                ))}
              </div>
            )}
          </section>
        ) : (
        <>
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

                  <label>Destination</label>

                  <input
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                    placeholder="Enter destination"
                  />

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
        </>
        )}
      </div>
    </main>
  );
}
