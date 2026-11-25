
import express from "express";
import cors from "cors";
import { createServer } from "http";
import { Server } from "socket.io";

import {
  createRide,
  joinRide,
  getRide,
  markMemberLeft,
  assignMemberRole,
  ridePublicView,
} from "./src/rideStore.js";

const app = express();
app.use(cors());
app.use(express.json());

const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: "*",
    methods: ["GET", "POST", "PUT"],
  },
});

// Include shared navigation whenever ride information is sent.
function publicRide(ride) {
  return {
    ...ridePublicView(ride),
    navigation: ride.navigation || null,
  };
}

function broadcastRide(ride) {
  io.to(ride.rideCode).emit("ride_state", publicRide(ride));
}

// HEALTH CHECK
app.get("/api/health", (req, res) => {
  res.json({ ok: true });
});

// CREATE RIDE
app.post("/api/rides", (req, res) => {
  try {
    const { name, destination, creatorName } = req.body || {};
    const { ride, creatorId } = createRide({
      name,
      destination,
      creatorName,
    });

    return res.status(201).json({
      success: true,
      rideCode: ride.rideCode,
      riderId: creatorId,
      ride: publicRide(ride),
    });
  } catch (error) {
    console.error("Create ride error:", error);
    return res.status(500).json({ error: "Could not create ride." });
  }
});

// JOIN RIDE
app.post("/api/rides/:code/join", (req, res) => {
  try {
    const { riderName } = req.body || {};

    if (typeof riderName !== "string" || !riderName.trim()) {
      return res.status(400).json({ error: "Enter your name." });
    }

    const result = joinRide(req.params.code, riderName.trim());

    if (!result) {
      return res.status(404).json({
        error: "Invalid ride code. Check and try again.",
      });
    }

    broadcastRide(result.ride);

    return res.status(200).json({
      success: true,
      message: "Successfully joined the ride.",
      rideCode: result.ride.rideCode,
      riderId: result.riderId,
      ride: publicRide(result.ride),
    });
  } catch (error) {
    console.error("Join ride error:", error);
    return res.status(500).json({ error: "Could not join ride." });
  }
});

// GET RIDE
app.get("/api/rides/:code", (req, res) => {
  const ride = getRide(req.params.code);

  if (!ride) {
    return res.status(404).json({ error: "Ride not found." });
  }

  return res.json(publicRide(ride));
});

// ADMIN: SHARE DESTINATION AND ROUTE WITH THE CREW
app.put("/api/rides/:code/navigation", (req, res) => {
  try {
    const ride = getRide(req.params.code);

    if (!ride) {
      return res.status(404).json({ error: "Ride not found." });
    }

    const {
      adminId,
      destination,
      destinationName,
      destinationLat,
      destinationLng,
      stops = [],
      route,
      distance,
      duration,
    } = req.body || {};

    // Only the ride creator/Admin can publish navigation.
    if (adminId !== ride.creatorId) {
      return res.status(403).json({
        error: "Only the ride Admin can update navigation.",
      });
    }

    if (
      typeof destination !== "string" ||
      !destination.trim() ||
      !Array.isArray(route) ||
      route.length < 2 ||
      !route.every(
        (point) =>
          Array.isArray(point) &&
          point.length === 2 &&
          Number.isFinite(Number(point[0])) &&
          Number.isFinite(Number(point[1]))
      ) ||
      !Number.isFinite(Number(destinationLat)) ||
      !Number.isFinite(Number(destinationLng))
    ) {
      return res.status(400).json({
        error: "Invalid destination or route information.",
      });
    }

    ride.navigation = {
      destination: destination.trim(),
      destinationName: destinationName || destination.trim(),
      destinationLat: Number(destinationLat),
      destinationLng: Number(destinationLng),
      stops: Array.isArray(stops) ? stops.slice(0, 5).map((stop) => ({ name: String(stop.name || ""), lat: Number(stop.lat), lng: Number(stop.lng) })) : [],
      route: route.map((point) => [
        Number(point[0]),
        Number(point[1]),
      ]),
      distance: Number(distance),
      duration: Number(duration),
      updatedAt: Date.now(),
    };

    // Send the updated route to every connected member.
    broadcastRide(ride);

    return res.json({
      success: true,
      message: "Navigation shared with the convoy.",
      ride: publicRide(ride),
    });
  } catch (error) {
    console.error("Navigation update error:", error);
    return res.status(500).json({
      error: "Could not share navigation.",
    });
  }
});

// ADMIN ROLE MANAGEMENT
app.put("/api/rides/:code/members/:riderId/role", (req, res) => {
  try {
    const { adminId, role } = req.body || {};

    const result = assignMemberRole(
      req.params.code,
      adminId,
      req.params.riderId,
      role
    );

    if (result.error) {
      return res.status(result.status).json({
        error: result.error,
      });
    }

    broadcastRide(result.ride);

    return res.json({
      success: true,
      message:
        role === "tailEnder"
          ? "Tail Ender assigned successfully."
          : "Rider role changed to Member.",
      ride: publicRide(result.ride),
    });
  } catch (error) {
    console.error("Role update error:", error);
    return res.status(500).json({
      error: "Could not update rider role.",
    });
  }
});

// SOCKET.IO
io.on("connection", (socket) => {
  console.log("Connected:", socket.id);

  socket.on("join_room", ({ rideCode, riderId } = {}) => {
    if (!rideCode || !riderId) return;

    const ride = getRide(rideCode);
    if (!ride) return;

    const member = ride.members.get(riderId);

    if (!member || member.status === "left") {
      socket.emit("join_error", {
        message: "You cannot join this ride.",
      });
      return;
    }

    socket.join(ride.rideCode);
    socket.data.rideCode = ride.rideCode;
    socket.data.riderId = riderId;

    member.online = true;

    socket.emit("ride_state", publicRide(ride));
    broadcastRide(ride);
  });

  // GPS LOCATION UPDATES
  socket.on("location_update", ({ lat, lng, speed } = {}) => {
    const { rideCode, riderId } = socket.data;

    if (!rideCode || !riderId) return;

    const ride = getRide(rideCode);
    if (!ride) return;

    const member = ride.members.get(riderId);

    if (!member || member.status === "left") return;

    if (
      !Number.isFinite(Number(lat)) ||
      !Number.isFinite(Number(lng))
    ) {
      return;
    }

    member.lat = Number(lat);
    member.lng = Number(lng);
    member.speed = speed ?? null;
    member.lastUpdate = Date.now();

    broadcastRide(ride);
  });

  // LEAVE RIDE
  socket.on("leave_ride", () => {
    const { rideCode, riderId } = socket.data;

    if (!rideCode || !riderId) return;

    const result = markMemberLeft(rideCode, riderId);
    if (!result) return;

    socket.leave(rideCode);
    broadcastRide(result.ride);

    socket.emit("leave_success", {
      message: "You have left the ride.",
    });
  });

  // DISCONNECT
  socket.on("disconnect", () => {
    const { rideCode, riderId } = socket.data;

    if (!rideCode || !riderId) return;

    const ride = getRide(rideCode);
    if (!ride) return;

    const member = ride.members.get(riderId);

    if (member && member.status !== "left") {
      member.online = false;
    }

    broadcastRide(ride);
  });
});

const PORT = process.env.PORT || 4000;

httpServer.listen(PORT, () => {
  console.log(`CONVOY backend running on port ${PORT}`);
});
