import { createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { prisma } from "./db.js";

const scrypt = promisify(scryptCallback);
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7;

function secret() {
  const value = process.env.JWT_SECRET;
  if (!value || value.length < 32) throw new Error("JWT_SECRET must be configured with at least 32 characters.");
  return value;
}
function sign(payload) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS })).toString("base64url");
  const unsigned = header + "." + body;
  return unsigned + "." + createHmac("sha256", secret()).update(unsigned).digest("base64url");
}
export function verifyToken(token) {
  try {
    const [header, body, signature] = String(token || "").split(".");
    if (!header || !body || !signature) return null;
    const expected = createHmac("sha256", secret()).update(header + "." + body).digest();
    const actual = Buffer.from(signature, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!payload.sub || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}
export function issueToken(user) {
  return sign({ sub: user.id, email: user.email });
}
export async function authenticateRequest(req, _res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  req.auth = token ? verifyToken(token) : null;
  next();
}
export async function registerAccount({ email, name, password }) {
  secret();
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const normalizedName = String(name || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) return { error: "Enter a valid email address.", status: 400 };
  if (normalizedName.length < 2 || normalizedName.length > 80) return { error: "Name must be between 2 and 80 characters.", status: 400 };
  if (typeof password !== "string" || password.length < 8 || password.length > 128) return { error: "Password must be 8–128 characters.", status: 400 };
  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) return { error: "An account with this email already exists.", status: 409 };
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  const user = await prisma.user.create({ data: { email: normalizedEmail, name: normalizedName, passwordHash: salt.toString("hex") + ":" + Buffer.from(hash).toString("hex") } });
  return { user: publicUser(user), token: issueToken(user) };
}
export async function loginAccount({ email, password }) {
  secret();
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (!user?.passwordHash) return { error: "Email or password is incorrect.", status: 401 };
  const [saltHex, hashHex] = user.passwordHash.split(":");
  const actual = Buffer.from(await scrypt(String(password || ""), Buffer.from(saltHex, "hex"), 64));
  const expected = Buffer.from(hashHex, "hex");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return { error: "Email or password is incorrect.", status: 401 };
  return { user: publicUser(user), token: issueToken(user) };
}
export async function googleLogin(idToken) {
  secret();
  if (!process.env.GOOGLE_CLIENT_ID) return { error: "Google Sign-In is not configured yet. Add GOOGLE_CLIENT_ID to the backend environment.", status: 503 };
  if (typeof idToken !== "string" || idToken.length > 10000) return { error: "Invalid Google credential.", status: 400 };
  const response = await fetch("https://oauth2.googleapis.com/tokeninfo?id_token=" + encodeURIComponent(idToken));
  if (!response.ok) return { error: "Google could not verify this sign-in. Please try again.", status: 401 };
  const claims = await response.json();
  if (claims.aud !== process.env.GOOGLE_CLIENT_ID || claims.email_verified !== "true" || !claims.sub || !claims.email) {
    return { error: "Google account verification failed.", status: 401 };
  }
  const email = String(claims.email).toLowerCase();
  let user = await prisma.user.findFirst({ where: { OR: [{ googleSub: claims.sub }, { email }] } });
  if (user) {
    user = await prisma.user.update({ where: { id: user.id }, data: { googleSub: claims.sub, name: user.name || claims.name || email.split("@")[0] } });
  } else {
    user = await prisma.user.create({ data: { email, name: claims.name || email.split("@")[0], googleSub: claims.sub } });
  }
  return { user: publicUser(user), token: issueToken(user) };
}
export async function getAccount(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  return user ? publicUser(user) : null;
}
export async function updateRiderProfile(userId, { name, bikeBrand, bikeModel, bikeType, ridingExperience }) {
  const normalizedName = String(name || "").trim();
  const brand = String(bikeBrand || "").trim();
  const model = String(bikeModel || "").trim();
  const type = String(bikeType || "").trim();
  const experience = String(ridingExperience || "").trim();
  if (normalizedName.length < 2 || normalizedName.length > 80) return { error: "Name must be between 2 and 80 characters.", status: 400 };
  if (brand.length > 60 || model.length > 80) return { error: "Bike brand or model is too long.", status: 400 };
  const allowedTypes = ["Sport", "Cruiser", "Touring", "Adventure", "Commuter", "Other"];
  if (type && !allowedTypes.includes(type)) return { error: "Choose a valid bike type.", status: 400 };
  const allowedExperience = ["Beginner", "Intermediate", "Experienced"];
  if (experience && !allowedExperience.includes(experience)) return { error: "Choose a valid riding experience level.", status: 400 };
  const user = await prisma.user.update({
    where: { id: userId },
    data: { name: normalizedName, bikeBrand: brand || null, bikeModel: model || null, bikeType: type || null, ridingExperience: experience || null },
  });
  return { user: publicUser(user) };
}
export async function updateEmergencyContact(userId, { emergencyContactName, emergencyContactPhone }) {
  const name = String(emergencyContactName || "").trim();
  const phone = String(emergencyContactPhone || "").trim();
  if (name.length > 80 || phone.length > 30) return { error: "Emergency contact details are too long.", status: 400 };
  const user = await prisma.user.update({ where: { id: userId }, data: { emergencyContactName: name || null, emergencyContactPhone: phone || null } });
  return { user: publicUser(user) };
}
function publicUser(user) {
  return { id: user.id, email: user.email, name: user.name, emergencyContactName: user.emergencyContactName, emergencyContactPhone: user.emergencyContactPhone, bikeBrand: user.bikeBrand, bikeModel: user.bikeModel, bikeType: user.bikeType, ridingExperience: user.ridingExperience, createdAt: user.createdAt };
}

export async function getAccountRideHistory(userId) {
  const memberships = await prisma.rideMember.findMany({
    where: { userId },
    orderBy: { joinedAt: "desc" },
    take: 30,
    include: { ride: { select: { rideCode: true, name: true, destination: true, status: true, createdAt: true, startedAt: true, endedAt: true } } },
  });
  return memberships.map((membership) => ({
    rideCode: membership.ride.rideCode,
    riderId: membership.riderId,
    name: membership.ride.name,
    destination: membership.ride.destination,
    status: membership.ride.status,
    role: membership.isAdmin ? "Admin" : membership.role,
    joinedAt: membership.joinedAt,
    startedAt: membership.ride.startedAt,
    endedAt: membership.ride.endedAt,
  }));
}
