import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import RideDashboard from "./RideDashboard";
import "./App.css";

const API = "http://localhost:4000";
const RIDE_SESSION_KEY = "convoy.activeRide";

export default function App() {
  const [mode, setMode] = useState(null);

  const [riderName, setRiderName] = useState("");
  const [rideName, setRideName] = useState("Weekend Ride");
  const [destination, setDestination] = useState("");
  const [rideCodeInput, setRideCodeInput] = useState("");

  const [ride, setRide] = useState(null);
  const [riderId, setRiderId] = useState(null);
  const [members, setMembers] = useState([]);
  const [socketConnection, setSocketConnection] = useState(null);

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [isRestoring, setIsRestoring] = useState(true);

  const socketRef = useRef(null);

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

        <button
          className="nav-button"
          onClick={() => {
            setMode("create");
            setError("");
          }}
        >
          Start a Ride →
        </button>
      </nav>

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
      </div>
    </main>
  );
}
