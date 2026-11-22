ALTER TABLE "RideNavigation"
ADD COLUMN "stops" JSONB NOT NULL DEFAULT '[]'::jsonb;
