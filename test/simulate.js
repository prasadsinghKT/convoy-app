import { io } from "socket.io-client";

const RIDE_CODE = "6PCSG3";
const PRASAD_ID = "rider_1790698682819_zklkoz";
const RAHUL_ID = "rider_1790698707491_5tes4g";

const s1 = io("http://localhost:4000");
const s2 = io("http://localhost:4000");

s1.on("connect", () => {
  s1.emit("join_room", { rideCode: RIDE_CODE, riderId: PRASAD_ID });
  s1.emit("location_update", { lat: 15.2993, lng: 74.124, speed: 40 }); // Goa-ish coords
});

s2.on("connect", () => {
  s2.emit("join_room", { rideCode: RIDE_CODE, riderId: RAHUL_ID });
  s2.emit("location_update", { lat: 15.2993, lng: 74.124, speed: 40 }); // same spot initially
});

s1.on("separation_alert", (data) => console.log("[Prasad's client sees alert]", data));
s2.on("separation_alert", (data) => console.log("[Rahul's client sees alert]", data));
s1.on("ride_state", (data) => console.log("[ride_state]", JSON.stringify(data.members.map(m => ({n:m.name, lat:m.lat, lng:m.lng, sep:m.separated})))));

setTimeout(() => {
  console.log(">>> Moving Rahul ~1km away (should exceed 150m demo threshold)");
  s2.emit("location_update", { lat: 15.308, lng: 74.124, speed: 40 }); // ~1km north
}, 1000);

setTimeout(() => {
  console.log(">>> Waiting for 15s confirm buffer to elapse...");
}, 1500);

setTimeout(() => {
  console.log(">>> Sending another ping for Rahul (buffer should now be exceeded -> alert expected)");
  s2.emit("location_update", { lat: 15.308, lng: 74.124, speed: 0 });
}, 16000);

setTimeout(() => {
  console.log(">>> Test complete, exiting");
  process.exit(0);
}, 18000);