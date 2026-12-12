ALTER TABLE "products" DROP COLUMN IF EXISTS "category_id";
--> statement-breakpoint
ALTER TABLE "products" DROP COLUMN IF EXISTS "brand_id";
--> statement-breakpoint
DROP TABLE IF EXISTS "categories";
--> statement-breakpoint
DROP TABLE IF EXISTS "brands";
