CREATE EXTENSION IF NOT EXISTS postgis;
-- CreateEnum
CREATE TYPE "ShiftType" AS ENUM ('MORNING_0600', 'AFTERNOON_1400', 'NIGHT_2200');

-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('FEMALE', 'MALE', 'OTHER', 'UNDISCLOSED');

-- CreateEnum
CREATE TYPE "VehicleType" AS ENUM ('E_RICKSHAW', 'TEMPO_TRAVELLER', 'MINI_BUS', 'EV_VAN');

-- CreateEnum
CREATE TYPE "TripStatus" AS ENUM ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BoardingStatus" AS ENUM ('SCHEDULED', 'BOARDED', 'DROPPED', 'NO_SHOW', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BoardingMethod" AS ENUM ('QR_SCAN', 'DRIVER_TAP', 'GEOFENCE');

-- CreateEnum
CREATE TYPE "IncidentType" AS ENUM ('SOS', 'ROUTE_DEVIATION', 'NIGHT_ESCORT_MISSING');

-- CreateEnum
CREATE TYPE "LedgerAccount" AS ENUM ('EMPLOYER_SUBSIDY', 'WORKER_COPAY', 'VENDOR_PAYABLE');

-- CreateTable
CREATE TABLE "IndustrialCluster" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "boundary" geometry(Polygon, 4326),

    CONSTRAINT "IndustrialCluster_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Factory" (
    "id" TEXT NOT NULL,
    "clusterId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "employerSubsidyPercent" INTEGER NOT NULL,
    "maxSubsidyCapInr" DECIMAL(10,2) NOT NULL,
    "minimumCopayPaise" INTEGER NOT NULL DEFAULT 0,
    "requireAttendanceSync" BOOLEAN NOT NULL DEFAULT true,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',

    CONSTRAINT "Factory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shift" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "type" "ShiftType" NOT NULL,
    "localMinute" INTEGER NOT NULL,

    CONSTRAINT "Shift_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FactoryGate" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "location" geography(Point, 4326),

    CONSTRAINT "FactoryGate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Worker" (
    "id" TEXT NOT NULL,
    "factoryId" TEXT NOT NULL,
    "employeeCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contractorName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "preferredLanguage" TEXT NOT NULL DEFAULT 'en',
    "gender" "Gender" NOT NULL,
    "homeLocation" geography(Point, 4326),
    "qrBadgeToken" TEXT NOT NULL,
    "walletBalanceInr" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "assignedShiftId" TEXT NOT NULL,
    "pickupStopId" TEXT NOT NULL,

    CONSTRAINT "Worker_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VirtualStop" (
    "id" TEXT NOT NULL,
    "clusterId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "vernacularNames" JSONB NOT NULL,
    "location" geography(Point, 4326),
    "geofenceRadiusMeters" INTEGER NOT NULL DEFAULT 100,

    CONSTRAINT "VirtualStop_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FleetVendor" (
    "id" TEXT NOT NULL,
    "clusterId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "ratePaisePerKm" INTEGER NOT NULL,

    CONSTRAINT "FleetVendor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vehicle" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "registration" TEXT NOT NULL,
    "type" "VehicleType" NOT NULL,
    "seatCapacity" INTEGER NOT NULL,
    "isEv" BOOLEAN NOT NULL,

    CONSTRAINT "Vehicle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Driver" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "licenseNumber" TEXT NOT NULL,
    "licenseExpiry" TIMESTAMPTZ NOT NULL,
    "kycVerified" BOOLEAN NOT NULL,
    "bgCheckVerified" BOOLEAN NOT NULL,
    "photoUrl" TEXT,

    CONSTRAINT "Driver_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RouteCorridor" (
    "id" TEXT NOT NULL,
    "clusterId" TEXT NOT NULL,
    "waypoints" JSONB NOT NULL,
    "plannedPath" geography(LineString, 4326),

    CONSTRAINT "RouteCorridor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Trip" (
    "id" TEXT NOT NULL,
    "clusterId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "corridorId" TEXT NOT NULL,
    "shiftType" "ShiftType" NOT NULL,
    "serviceDate" TEXT NOT NULL,
    "isReturn" BOOLEAN NOT NULL DEFAULT false,
    "scheduledDeparture" TIMESTAMPTZ NOT NULL,
    "scheduledArrival" TIMESTAMPTZ NOT NULL,
    "status" "TripStatus" NOT NULL DEFAULT 'SCHEDULED',
    "requiresSecurityEscort" BOOLEAN NOT NULL DEFAULT false,
    "escortVerifiedAt" TIMESTAMPTZ,
    "completedAt" TIMESTAMPTZ,
    "actualDistanceMeters" INTEGER NOT NULL DEFAULT 0,
    "lastLat" DOUBLE PRECISION,
    "lastLng" DOUBLE PRECISION,
    "lastPingAt" TIMESTAMPTZ,

    CONSTRAINT "Trip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingAndBoardingLog" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "pickupStopId" TEXT NOT NULL,
    "dropGateId" TEXT NOT NULL,
    "status" "BoardingStatus" NOT NULL DEFAULT 'SCHEDULED',
    "boardingMethod" "BoardingMethod",
    "boardedAt" TIMESTAMPTZ,
    "safeDropAt" TIMESTAMPTZ,
    "confirmedAt" TIMESTAMPTZ,
    "employerSubsidyPaise" INTEGER NOT NULL DEFAULT 0,
    "workerCopayPaise" INTEGER NOT NULL DEFAULT 0,
    "attendanceVerified" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "BookingAndBoardingLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BoardingScan" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "scannedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "BoardingScan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "account" "LedgerAccount" NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SafetyIncident" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "type" "IncidentType" NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "resolvedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SafetyIncident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookReceipt" (
    "id" TEXT NOT NULL,
    "reply" TEXT NOT NULL,
    "receivedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Factory_clusterId_idx" ON "Factory"("clusterId");

-- CreateIndex
CREATE UNIQUE INDEX "Shift_factoryId_type_key" ON "Shift"("factoryId", "type");

-- CreateIndex
CREATE INDEX "FactoryGate_factoryId_idx" ON "FactoryGate"("factoryId");

-- CreateIndex
CREATE UNIQUE INDEX "Worker_phone_key" ON "Worker"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "Worker_qrBadgeToken_key" ON "Worker"("qrBadgeToken");

-- CreateIndex
CREATE INDEX "Worker_assignedShiftId_idx" ON "Worker"("assignedShiftId");

-- CreateIndex
CREATE UNIQUE INDEX "Worker_factoryId_employeeCode_key" ON "Worker"("factoryId", "employeeCode");

-- CreateIndex
CREATE INDEX "VirtualStop_clusterId_idx" ON "VirtualStop"("clusterId");

-- CreateIndex
CREATE INDEX "FleetVendor_clusterId_idx" ON "FleetVendor"("clusterId");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_registration_key" ON "Vehicle"("registration");

-- CreateIndex
CREATE INDEX "Vehicle_vendorId_idx" ON "Vehicle"("vendorId");

-- CreateIndex
CREATE UNIQUE INDEX "Driver_vehicleId_key" ON "Driver"("vehicleId");

-- CreateIndex
CREATE UNIQUE INDEX "Driver_phone_key" ON "Driver"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "Driver_licenseNumber_key" ON "Driver"("licenseNumber");

-- CreateIndex
CREATE INDEX "RouteCorridor_clusterId_idx" ON "RouteCorridor"("clusterId");

-- CreateIndex
CREATE INDEX "Trip_clusterId_serviceDate_shiftType_idx" ON "Trip"("clusterId", "serviceDate", "shiftType");

-- CreateIndex
CREATE INDEX "Trip_vehicleId_scheduledDeparture_scheduledArrival_idx" ON "Trip"("vehicleId", "scheduledDeparture", "scheduledArrival");

-- CreateIndex
CREATE INDEX "BookingAndBoardingLog_workerId_idx" ON "BookingAndBoardingLog"("workerId");

-- CreateIndex
CREATE UNIQUE INDEX "BookingAndBoardingLog_tripId_workerId_key" ON "BookingAndBoardingLog"("tripId", "workerId");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerEntry_bookingId_account_key" ON "LedgerEntry"("bookingId", "account");

-- CreateIndex
CREATE INDEX "SafetyIncident_tripId_resolvedAt_idx" ON "SafetyIncident"("tripId", "resolvedAt");

-- AddForeignKey
ALTER TABLE "Factory" ADD CONSTRAINT "Factory_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "IndustrialCluster"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shift" ADD CONSTRAINT "Shift_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "Factory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FactoryGate" ADD CONSTRAINT "FactoryGate_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "Factory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Worker" ADD CONSTRAINT "Worker_factoryId_fkey" FOREIGN KEY ("factoryId") REFERENCES "Factory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Worker" ADD CONSTRAINT "Worker_assignedShiftId_fkey" FOREIGN KEY ("assignedShiftId") REFERENCES "Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Worker" ADD CONSTRAINT "Worker_pickupStopId_fkey" FOREIGN KEY ("pickupStopId") REFERENCES "VirtualStop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VirtualStop" ADD CONSTRAINT "VirtualStop_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "IndustrialCluster"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FleetVendor" ADD CONSTRAINT "FleetVendor_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "IndustrialCluster"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vehicle" ADD CONSTRAINT "Vehicle_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "FleetVendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Driver" ADD CONSTRAINT "Driver_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "FleetVendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Driver" ADD CONSTRAINT "Driver_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RouteCorridor" ADD CONSTRAINT "RouteCorridor_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "IndustrialCluster"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_clusterId_fkey" FOREIGN KEY ("clusterId") REFERENCES "IndustrialCluster"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Trip" ADD CONSTRAINT "Trip_corridorId_fkey" FOREIGN KEY ("corridorId") REFERENCES "RouteCorridor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingAndBoardingLog" ADD CONSTRAINT "BookingAndBoardingLog_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingAndBoardingLog" ADD CONSTRAINT "BookingAndBoardingLog_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "Worker"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingAndBoardingLog" ADD CONSTRAINT "BookingAndBoardingLog_pickupStopId_fkey" FOREIGN KEY ("pickupStopId") REFERENCES "VirtualStop"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingAndBoardingLog" ADD CONSTRAINT "BookingAndBoardingLog_dropGateId_fkey" FOREIGN KEY ("dropGateId") REFERENCES "FactoryGate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BoardingScan" ADD CONSTRAINT "BoardingScan_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "BookingAndBoardingLog"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "BookingAndBoardingLog"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SafetyIncident" ADD CONSTRAINT "SafetyIncident_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX worker_home_gist ON "Worker" USING GIST ("homeLocation");
CREATE INDEX virtual_stop_gist ON "VirtualStop" USING GIST (location);
CREATE INDEX factory_gate_gist ON "FactoryGate" USING GIST (location);
CREATE INDEX corridor_path_gist ON "RouteCorridor" USING GIST ("plannedPath");
ALTER TABLE "Vehicle" ADD CONSTRAINT vehicle_capacity_valid CHECK ("seatCapacity" BETWEEN 1 AND 100);
ALTER TABLE "Factory" ADD CONSTRAINT factory_subsidy_valid CHECK ("employerSubsidyPercent" BETWEEN 0 AND 100 AND "maxSubsidyCapInr" >= 0 AND "minimumCopayPaise" >= 0);
ALTER TABLE "Trip" ADD CONSTRAINT trip_time_valid CHECK ("scheduledArrival" >= "scheduledDeparture" AND "actualDistanceMeters" >= 0);
