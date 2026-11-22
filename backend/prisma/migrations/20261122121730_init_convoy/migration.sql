-- CreateTable
CREATE TABLE "Ride" (
    "rideId" TEXT NOT NULL,
    "rideCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "destination" TEXT NOT NULL DEFAULT '',
    "creatorId" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "Ride_pkey" PRIMARY KEY ("rideId")
);

-- CreateTable
CREATE TABLE "RideMember" (
    "riderId" TEXT NOT NULL,
    "rideCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'member',
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "online" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'riding',
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "speed" DOUBLE PRECISION,
    "lastUpdate" TIMESTAMP(3),
    "separated" BOOLEAN NOT NULL DEFAULT false,
    "separatedSince" TIMESTAMP(3),
    "separationType" TEXT,
    "separationDistance" DOUBLE PRECISION,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMP(3),

    CONSTRAINT "RideMember_pkey" PRIMARY KEY ("riderId")
);

-- CreateTable
CREATE TABLE "RideNavigation" (
    "id" TEXT NOT NULL,
    "rideCode" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "destinationName" TEXT NOT NULL,
    "destinationLat" DOUBLE PRECISION NOT NULL,
    "destinationLng" DOUBLE PRECISION NOT NULL,
    "route" JSONB NOT NULL,
    "distance" DOUBLE PRECISION,
    "duration" DOUBLE PRECISION,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RideNavigation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExitRequest" (
    "id" TEXT NOT NULL,
    "rideCode" TEXT NOT NULL,
    "riderId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "reviewedBy" TEXT,

    CONSTRAINT "ExitRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RideEvent" (
    "id" TEXT NOT NULL,
    "rideCode" TEXT NOT NULL,
    "riderId" TEXT,
    "eventType" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RideEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LocationHistory" (
    "id" TEXT NOT NULL,
    "rideCode" TEXT NOT NULL,
    "riderId" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "speed" DOUBLE PRECISION,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LocationHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Ride_rideCode_key" ON "Ride"("rideCode");

-- CreateIndex
CREATE INDEX "Ride_createdAt_idx" ON "Ride"("createdAt");

-- CreateIndex
CREATE INDEX "Ride_status_idx" ON "Ride"("status");

-- CreateIndex
CREATE INDEX "RideMember_rideCode_status_idx" ON "RideMember"("rideCode", "status");

-- CreateIndex
CREATE UNIQUE INDEX "RideMember_rideCode_riderId_key" ON "RideMember"("rideCode", "riderId");

-- CreateIndex
CREATE UNIQUE INDEX "RideNavigation_rideCode_key" ON "RideNavigation"("rideCode");

-- CreateIndex
CREATE INDEX "ExitRequest_rideCode_status_idx" ON "ExitRequest"("rideCode", "status");

-- CreateIndex
CREATE INDEX "RideEvent_rideCode_createdAt_idx" ON "RideEvent"("rideCode", "createdAt");

-- CreateIndex
CREATE INDEX "RideEvent_riderId_idx" ON "RideEvent"("riderId");

-- CreateIndex
CREATE INDEX "LocationHistory_rideCode_recordedAt_idx" ON "LocationHistory"("rideCode", "recordedAt");

-- CreateIndex
CREATE INDEX "LocationHistory_riderId_recordedAt_idx" ON "LocationHistory"("riderId", "recordedAt");

-- AddForeignKey
ALTER TABLE "RideMember" ADD CONSTRAINT "RideMember_rideCode_fkey" FOREIGN KEY ("rideCode") REFERENCES "Ride"("rideCode") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RideNavigation" ADD CONSTRAINT "RideNavigation_rideCode_fkey" FOREIGN KEY ("rideCode") REFERENCES "Ride"("rideCode") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExitRequest" ADD CONSTRAINT "ExitRequest_rideCode_fkey" FOREIGN KEY ("rideCode") REFERENCES "Ride"("rideCode") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExitRequest" ADD CONSTRAINT "ExitRequest_riderId_fkey" FOREIGN KEY ("riderId") REFERENCES "RideMember"("riderId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RideEvent" ADD CONSTRAINT "RideEvent_rideCode_fkey" FOREIGN KEY ("rideCode") REFERENCES "Ride"("rideCode") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationHistory" ADD CONSTRAINT "LocationHistory_rideCode_fkey" FOREIGN KEY ("rideCode") REFERENCES "Ride"("rideCode") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationHistory" ADD CONSTRAINT "LocationHistory_riderId_fkey" FOREIGN KEY ("riderId") REFERENCES "RideMember"("riderId") ON DELETE CASCADE ON UPDATE CASCADE;
