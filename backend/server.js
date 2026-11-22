import "dotenv/config";
import express from "express";
import cors from "cors";
import { createServer } from "node:http";
import { Server } from "socket.io";

import {
  createRide,
  joinRide,
  getRide,
  markMemberLeft,
  assignMemberRole,
  updateNavigation,
  setMemberOnline,
  updateMemberLocation,
} from "./src/rideStore.js";
import { prisma } from "./src/db.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: "*", methods: ["GET", "POST", "PUT"] },
});

function publicRide(ride) {
  return ride;
}

function broadcastRide(ride) {
  if (ride) io.to(ride.rideCode).emit("ride_state", publicRide(ride));
}

app.get("/api/health", async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return res.json({ ok: true, database: "connected" });
  } catch (error) {
    console.error("Health check database error:", error);
    return res.status(503).json({ ok: false, database: "unavailable" });
  }
});

app.post("/api/rides", async (req, res) => {
  try {
    const { name, destination, creatorName } = req.body || {};
    if (name != null && typeof name !== "string") {
      return res.status(400).json({ error: "Ride name must be text." });
    }
    const { ride, creatorId } = await createRide({ name, destination, creatorName });
    return res.status(201).json({
      success: true, rideCode: ride.rideCode, riderId: creatorId, ride,
    });
  } catch (error) {
    console.error("Create ride error:", error);
    return res.status(500).json({ error: "Could not create ride." });
  }
});

app.post("/api/rides/:code/join", async (req, res) => {
  try {
    const { riderName } = req.body || {};
    if (typeof riderName !== "string" || !riderName.trim()) {
      return res.status(400).json({ error: "Enter your name." });
    }
    const result = await joinRide(req.params.code, riderName.trim());
    if (!result) return res.status(404).json({ error: "Invalid ride code. Check and try again." });
    broadcastRide(result.ride);
    return res.status(200).json({
      success: true, message: "Successfully joined the ride.",
      rideCode: result.ride.rideCode, riderId: result.riderId, ride: result.ride,
    });
  } catch (error) {
    console.error("Join ride error:", error);
    return res.status(500).json({ error: "Could not join ride." });
  }
});

app.get("/api/rides/:code", async (req, res) => {
  try {
    const ride = await getRide(req.params.code);
    if (!ride) return res.status(404).json({ error: "Ride not found." });
    return res.json(ride);
  } catch (error) {
    console.error("Get ride error:", error);
    return res.status(500).json({ error: "Could not retrieve ride." });
  }
});

app.put("/api/rides/:code/navigation", async (req, res) => {
  try {
    const {
      adminId, destination, destinationName, destinationLat, destinationLng,
      route, distance, duration,
    } = req.body || {};

    if (
      typeof destination !== "string" || !destination.trim() ||
      !Array.isArray(route) || route.length < 2 ||
      !route.every((point) =>
        Array.isArray(point) && point.length === 2 &&
        Number.isFinite(Number(point[0])) && Number.isFinite(Number(point[1]))
      ) ||
      !Number.isFinite(Number(destinationLat)) ||
      !Number.isFinite(Number(destinationLng))
    ) {
      return res.status(400).json({ error: "Invalid destination or route information." });
    }

    const result = await updateNavigation(req.params.code, adminId, {
      destination: destination.trim(),
      destinationName: String(destinationName || destination).trim(),
      destinationLat: Number(destinationLat),
      destinationLng: Number(destinationLng),
      route: route.map((point) => [Number(point[0]), Number(point[1])]),
      distance: Number.isFinite(Number(distance)) ? Number(distance) : null,
      duration: Number.isFinite(Number(duration)) ? Number(duration) : null,
    });

    if (result.error) return res.status(result.status).json({ error: result.error });
    broadcastRide(result.ride);
    return res.json({
      success: true, message: "Navigation shared with the convoy.", ride: result.ride,
    });
  } catch (error) {
    console.error("Navigation update error:", error);
    return res.status(500).json({ error: "Could not share navigation." });
  }
});

app.put("/api/rides/:code/members/:riderId/role", async (req, res) => {
  try {
    const { adminId, role } = req.body || {};
    const result = await assignMemberRole(
      req.params.code, adminId, req.params.riderId, role
    );
    if (result.error) return res.status(result.status).json({ error: result.error });
    broadcastRide(result.ride);
    const message = role === "leader"
      ? "Leader assigned successfully."
      : role === "tailEnder"
        ? "Tail Ender assigned successfully."
        : "Rider role changed to Member.";
    return res.json({ success: true, message, ride: result.ride });
  } catch (error) {
    console.error("Role update error:", error);
    return res.status(500).json({ error: "Could not update rider role." });
  }
});

io.on("connection", (socket) => {
  console.log("Connected:", socket.id);

  socket.on("join_room", async ({ rideCode, riderId } = {}) => {
    try {
      if (!rideCode || !riderId) return;
      const ride = await getRide(rideCode);
      if (!ride) return;
      const member = ride.members.find((item) => item.riderId === riderId);
      if (!member || member.status === "left") {
        socket.emit("join_error", { message: "You cannot join this ride." });
        return;
      }
      socket.join(ride.rideCode);
      socket.data.rideCode = ride.rideCode;
      socket.data.riderId = riderId;
      const updatedRide = await setMemberOnline(rideCode, riderId, true);
      socket.emit("ride_state", publicRide(updatedRide || ride));
      broadcastRide(updatedRide || ride);
    } catch (error) {
      console.error("Socket join error:", error);
      socket.emit("join_error", { message: "Could not join this ride right now." });
    }
  });

  socket.on("location_update", async ({ lat, lng, speed } = {}) => {
    try {
      const { rideCode, riderId } = socket.data;
      if (!rideCode || !riderId) return;
      const latitude = Number(lat);
      const longitude = Number(lng);
      if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
          !Number.isFinite(longitude) || longitude < -180 || longitude > 180) return;
      const updatedRide = await updateMemberLocation(rideCode, riderId, {
        lat: latitude, lng: longitude, speed,
      });
      if (updatedRide) broadcastRide(updatedRide);
    } catch (error) {
      console.error("Location update error:", error);
    }
  });

  socket.on("leave_ride", async () => {
    try {
      const { rideCode, riderId } = socket.data;
      if (!rideCode || !riderId) return;
      const result = await markMemberLeft(rideCode, riderId);
      if (!result) return;
      socket.leave(rideCode);
      broadcastRide(result.ride);
      socket.emit("leave_success", { message: "You have left the ride." });
    } catch (error) {
      console.error("Leave ride error:", error);
    }
  });

  socket.on("disconnect", async () => {
    try {
      const { rideCode, riderId } = socket.data;
      if (!rideCode || !riderId) return;
      const updatedRide = await setMemberOnline(rideCode, riderId, false);
      if (updatedRide) broadcastRide(updatedRide);
    } catch (error) {
      console.error("Disconnect update error:", error);
    }
  });
});

app.use((error, req, res, next) => {
  console.error("Unhandled request error:", error);
  if (res.headersSent) return next(error);
  return res.status(500).json({ error: "Unexpected server error." });
});

const PORT = process.env.PORT || 4000;
httpServer.listen(PORT, () => {
  console.log(`CONVOY backend running on port ${PORT}`);
});
