import "dotenv/config";
import express from "express";
import cors from "cors";
import { createServer } from "node:http";
import { Server } from "socket.io";
import {
  createRide, joinRide, getRide, getRideHistory, markMemberLeft, assignMemberRole, updateNavigation,
  setMemberOnline, updateMemberLocation, updateRideStatus, requestExit, reviewExitRequest, createSos,
} from "./src/rideStore.js";
import { prisma } from "./src/db.js";
import { authenticateRequest, registerAccount, loginAccount, googleLogin, getAccount, updateEmergencyContact, updateRiderProfile, getAccountRideHistory, verifyToken } from "./src/auth.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(authenticateRequest);
const httpServer = createServer(app);
const io = new Server(httpServer, { cors: { origin: "*", methods: ["GET", "POST", "PUT"] } });

function broadcastRide(ride) {
  if (ride) io.to(ride.rideCode).emit("ride_state", ride);
}
function handleResult(res, result) {
  if (result?.error) return res.status(result.status || 400).json({ error: result.error });
  broadcastRide(result?.ride);
  return res.json({ success: true, ride: result?.ride });
}

app.post("/api/auth/register", async (req, res) => {
  try {
    const result = await registerAccount(req.body || {});
    if (result.error) return res.status(result.status).json({ error: result.error });
    return res.status(201).json(result);
  } catch (error) { console.error("Register:", error); return res.status(500).json({ error: "Could not create account." }); }
});
app.post("/api/auth/login", async (req, res) => {
  try {
    const result = await loginAccount(req.body || {});
    if (result.error) return res.status(result.status).json({ error: result.error });
    return res.json(result);
  } catch (error) { console.error("Login:", error); return res.status(500).json({ error: "Could not sign in." }); }
});
app.post("/api/auth/google", async (req, res) => {
  try {
    const result = await googleLogin(req.body?.credential);
    if (result.error) return res.status(result.status).json({ error: result.error });
    return res.json(result);
  } catch (error) { console.error("Google login:", error); return res.status(500).json({ error: "Google sign-in could not be completed." }); }
});
app.get("/api/auth/me", async (req, res) => {
  if (!req.auth?.sub) return res.status(401).json({ error: "Please sign in." });
  const user = await getAccount(req.auth.sub);
  return user ? res.json({ user }) : res.status(401).json({ error: "Account not found." });
});
app.get("/api/auth/rides", async (req, res) => {
  if (!req.auth?.sub) return res.status(401).json({ error: "Please sign in." });
  try { return res.json({ rides: await getAccountRideHistory(req.auth.sub) }); }
  catch (error) { console.error("Ride history:", error); return res.status(500).json({ error: "Could not retrieve ride history." }); }
});
app.put("/api/auth/rider-profile", async (req, res) => {
  if (!req.auth?.sub) return res.status(401).json({ error: "Please sign in." });
  try {
    const result = await updateRiderProfile(req.auth.sub, req.body || {});
    if (result.error) return res.status(result.status).json({ error: result.error });
    return res.json(result);
  } catch (error) { console.error("Rider profile:", error); return res.status(500).json({ error: "Could not update rider profile." }); }
});
app.put("/api/auth/emergency-contact", async (req, res) => {
  if (!req.auth?.sub) return res.status(401).json({ error: "Please sign in." });
  try {
    const result = await updateEmergencyContact(req.auth.sub, req.body || {});
    if (result.error) return res.status(result.status).json({ error: result.error });
    return res.json(result);
  } catch (error) { console.error("Emergency contact:", error); return res.status(500).json({ error: "Could not update emergency contact." }); }
});

app.get("/api/health", async (_req, res) => {
  try { await prisma.$queryRaw`SELECT 1`; return res.json({ ok: true, database: "connected" }); }
  catch (error) { console.error("Health check:", error); return res.status(503).json({ ok: false, database: "unavailable" }); }
});

app.post("/api/rides", async (req, res) => {
  if (!req.auth?.sub) return res.status(401).json({ error: "Please sign in to create a ride." });
  try {
    const { name, destination, creatorName, navigation } = req.body || {};
    if (name != null && typeof name !== "string") return res.status(400).json({ error: "Ride name must be text." });
    if (!navigation) {
      return res.status(400).json({ error: "Navigation is missing. Enable location, choose a destination, and wait for the route to calculate before creating the ride." });
    }
    let initialNavigation = null;
    if (navigation) {
      const { destinationLat, destinationLng, route, destinationName, distance, duration, stops } = navigation;
      if (typeof destination !== "string" || !destination.trim() ||
        !Number.isFinite(Number(destinationLat)) || !Number.isFinite(Number(destinationLng)) ||
        !Array.isArray(route) || route.length < 2 ||
        !route.every((point) => Array.isArray(point) && point.length === 2 && point.every((value) => Number.isFinite(Number(value))))) {
        return res.status(400).json({ error: "The initial destination route is incomplete. Please select a destination and calculate its route." });
      }
      initialNavigation = {
        destination: destination.trim(),
        destinationName: String(destinationName || destination).trim(),
        destinationLat: Number(destinationLat),
        destinationLng: Number(destinationLng),
        route: route.map((point) => [Number(point[0]), Number(point[1])]),
        stops: Array.isArray(stops) ? stops : [],
        distance: Number.isFinite(Number(distance)) ? Number(distance) : null,
        duration: Number.isFinite(Number(duration)) ? Number(duration) : null,
      };
    }
    const { ride, creatorId } = await createRide({ name, destination, creatorName, navigation: initialNavigation, userId: req.auth?.sub || null });
    return res.status(201).json({ success: true, rideCode: ride.rideCode, riderId: creatorId, ride });
  } catch (error) { console.error("Create ride:", error); return res.status(500).json({ error: "Could not create ride." }); }
});

app.post("/api/rides/:code/join", async (req, res) => {
  try {
    const { riderName } = req.body || {};
    if (typeof riderName !== "string" || !riderName.trim()) return res.status(400).json({ error: "Enter your name." });
    const result = await joinRide(req.params.code, riderName.trim(), req.auth?.sub || null);
    if (!result) return res.status(404).json({ error: "Ride not found or no longer accepting riders." });
    broadcastRide(result.ride);
    return res.status(200).json({ success: true, message: "Successfully joined the ride.", rideCode: result.ride.rideCode, riderId: result.riderId, ride: result.ride });
  } catch (error) { console.error("Join ride:", error); return res.status(500).json({ error: "Could not join ride." }); }
});

app.get("/api/rides/:code/history", async (req, res) => {
  try {
    const ride = await getRideHistory(req.params.code);
    if (!ride) return res.status(404).json({ error: "Ride not found." });
    return res.json(ride);
  } catch (error) {
    console.error("Get ride history:", error);
    return res.status(500).json({ error: "Could not retrieve ride history." });
  }
});

app.get("/api/rides/:code", async (req, res) => {
  try {
    const ride = await getRide(req.params.code);
    if (!ride) return res.status(404).json({ error: "Ride not found." });
    return res.json(ride);
  } catch (error) { console.error("Get ride:", error); return res.status(500).json({ error: "Could not retrieve ride." }); }
});

app.put("/api/rides/:code/status", async (req, res) => {
  try {
    const { adminId, action } = req.body || {};
    const result = await updateRideStatus(req.params.code, adminId, action, req.auth?.sub || null);
    if (result.error) return res.status(result.status).json({ error: result.error });
    broadcastRide(result.ride);
    io.to(result.ride.rideCode).emit("ride_notification", { type: "status", status: result.ride.status, message: `Ride ${action === "end" ? "ended" : action === "pause" ? "paused" : action === "resume" ? "resumed" : "started"} by Admin` });
    return res.json({ success: true, ride: result.ride });
  } catch (error) { console.error("Ride status:", error); return res.status(500).json({ error: "Could not update ride status." }); }
});

app.post("/api/rides/:code/exit-requests", async (req, res) => {
  try { return handleResult(res, await requestExit(req.params.code, req.body?.riderId, req.auth?.sub || null)); }
  catch (error) { console.error("Exit request:", error); return res.status(500).json({ error: "Could not create exit request." }); }
});

app.put("/api/rides/:code/exit-requests/:requestId", async (req, res) => {
  try {
    const result = await reviewExitRequest(req.params.code, req.body?.adminId, req.params.requestId, req.body?.decision, req.auth?.sub || null);
    if (result.error) return res.status(result.status).json({ error: result.error });
    broadcastRide(result.ride);
    io.to(result.ride.rideCode).emit("ride_notification", { type: "exit", message: `An exit request was ${req.body.decision}.` });
    return res.json({ success: true, ride: result.ride });
  } catch (error) { console.error("Review exit:", error); return res.status(500).json({ error: "Could not review exit request." }); }
});

app.post("/api/rides/:code/sos", async (req, res) => {
  try {
    const result = await createSos(req.params.code, req.body?.riderId, req.body?.details, req.auth?.sub || null);
    if (result.error) return res.status(result.status).json({ error: result.error });
    broadcastRide(result.ride);
    io.to(result.ride.rideCode).emit("sos_alert", result.alert || { message: "A crew member needs help." });
    return res.json({ success: true, ride: result.ride, message: "SOS alert shared with connected crew members." });
  } catch (error) { console.error("SOS:", error); return res.status(500).json({ error: "Could not send SOS alert." }); }
});

app.put("/api/rides/:code/navigation", async (req, res) => {
  try {
    const { adminId, destination, destinationName, destinationLat, destinationLng, route, stops, distance, duration } = req.body || {};
    if (typeof destination !== "string" || !destination.trim() || !Array.isArray(route) || route.length < 2 ||
      !route.every((point) => Array.isArray(point) && point.length === 2 && Number.isFinite(Number(point[0])) && Number.isFinite(Number(point[1]))) ||
      !Number.isFinite(Number(destinationLat)) || !Number.isFinite(Number(destinationLng))) {
      return res.status(400).json({ error: "Invalid destination or route information." });
    }
    const result = await updateNavigation(req.params.code, adminId, {
      destination: destination.trim(), destinationName: String(destinationName || destination).trim(),
      destinationLat: Number(destinationLat), destinationLng: Number(destinationLng),
      route: route.map((point) => [Number(point[0]), Number(point[1])]),
      stops: Array.isArray(stops) ? stops : [],
      distance: Number.isFinite(Number(distance)) ? Number(distance) : null,
      duration: Number.isFinite(Number(duration)) ? Number(duration) : null,
    }, req.auth?.sub || null);
    if (result.error) return res.status(result.status).json({ error: result.error });
    broadcastRide(result.ride);
    return res.json({ success: true, message: "Navigation shared with the convoy.", ride: result.ride });
  } catch (error) { console.error("Navigation:", error); return res.status(500).json({ error: "Could not share navigation." }); }
});

app.put("/api/rides/:code/members/:riderId/role", async (req, res) => {
  try {
    const result = await assignMemberRole(req.params.code, req.body?.adminId, req.params.riderId, req.body?.role, req.auth?.sub || null);
    if (result.error) return res.status(result.status).json({ error: result.error });
    broadcastRide(result.ride);
    return res.json({ success: true, message: "Crew role updated.", ride: result.ride });
  } catch (error) { console.error("Role update:", error); return res.status(500).json({ error: "Could not update rider role." }); }
});

io.on("connection", (socket) => {
  socket.on("join_room", async ({ rideCode, riderId } = {}) => {
    try {
      if (!rideCode || !riderId) return;
      const ride = await getRide(rideCode);
      if (!ride) return;
      const member = ride.members.find((item) => item.riderId === riderId);
      if (!member || member.status === "left") { socket.emit("join_error", { message: "You cannot join this ride." }); return; }
      if (member.userId) {
        const account = verifyToken(socket.handshake.auth?.token);
        if (!account || account.sub !== member.userId) {
          socket.emit("join_error", { message: "Sign in with the account linked to this rider." });
          return;
        }
      }
      socket.join(ride.rideCode);
      socket.data.rideCode = ride.rideCode;
      socket.data.riderId = riderId;
      const updatedRide = await setMemberOnline(rideCode, riderId, true);
      socket.emit("ride_state", updatedRide || ride);
      broadcastRide(updatedRide || ride);
    } catch (error) { console.error("Socket join:", error); socket.emit("join_error", { message: "Could not join this ride right now." }); }
  });

  socket.on("location_update", async ({ lat, lng, speed } = {}) => {
    try {
      const { rideCode, riderId } = socket.data;
      if (!rideCode || !riderId) return;
      const latitude = Number(lat), longitude = Number(lng);
      if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) return;
      const updatedRide = await updateMemberLocation(rideCode, riderId, { lat: latitude, lng: longitude, speed });
      if (updatedRide) broadcastRide(updatedRide);
    } catch (error) { console.error("Location update:", error); }
  });

  socket.on("leave_ride", async () => {
    try {
      const { rideCode, riderId } = socket.data;
      if (!rideCode || !riderId) return;
      const result = await markMemberLeft(rideCode, riderId);
      if (result?.ride) { socket.leave(rideCode); broadcastRide(result.ride); socket.emit("leave_success", { message: "You have left the ride." }); }
    } catch (error) { console.error("Leave ride:", error); }
  });

  socket.on("disconnect", async () => {
    try {
      const { rideCode, riderId } = socket.data;
      if (!rideCode || !riderId) return;
      const updatedRide = await setMemberOnline(rideCode, riderId, false);
      if (updatedRide) broadcastRide(updatedRide);
    } catch (error) { console.error("Disconnect:", error); }
  });
});

app.use((error, req, res, next) => {
  console.error("Unhandled request error:", error);
  if (res.headersSent) return next(error);
  return res.status(500).json({ error: "Unexpected server error." });
});
const PORT = process.env.PORT || 4000;
httpServer.listen(PORT, () => console.log(`CONVOY backend running on port ${PORT}`));
