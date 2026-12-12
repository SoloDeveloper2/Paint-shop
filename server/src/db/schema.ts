import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: varchar("clerk_user_id", { length: 120 }).notNull().unique(),
  name: varchar("name", { length: 180 }),
  email: varchar("email", { length: 254 }),
  role: varchar("role", { length: 30 }).notNull().default("customer"),
  ...timestamps,
});

export const products = pgTable("products", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 180 }).notNull(),
  slug: varchar("slug", { length: 200 }).notNull().unique(),
  summary: varchar("summary", { length: 400 }),
  description: text("description"),
  specifications: jsonb("specifications").$type<Record<string, string>>().notNull().default({}),
  availableColours: jsonb("available_colours").$type<string[]>().notNull().default([]),
  availableSizes: jsonb("available_sizes").$type<string[]>().notNull().default([]),
  coverage: varchar("coverage", { length: 180 }),
  finish: varchar("finish", { length: 100 }),
  price: numeric("price", { precision: 12, scale: 2 }),
  currency: varchar("currency", { length: 3 }).notNull().default("INR"),
  isAvailable: boolean("is_available").notNull().default(true),
  isFeatured: boolean("is_featured").notNull().default(false),
  isPublished: boolean("is_published").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  ...timestamps,
}, (table) => [
  index("products_published_featured_idx").on(table.isPublished, table.isFeatured),
  check("products_nonnegative_price_check", sql`${table.price} is null or ${table.price} >= 0`),
]);

export const productImages = pgTable("product_images", {
  id: uuid("id").defaultRandom().primaryKey(),
  productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  url: text("url").notNull(),
  altText: varchar("alt_text", { length: 240 }),
  sortOrder: integer("sort_order").notNull().default(0),
  isPrimary: boolean("is_primary").notNull().default(false),
  ...timestamps,
}, (table) => [index("product_images_product_order_idx").on(table.productId, table.sortOrder)]);

export const wishlists = pgTable("wishlists", {
  id: uuid("id").defaultRandom().primaryKey(),
  clerkUserId: varchar("clerk_user_id", { length: 120 }).notNull(),
  productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  ...timestamps,
}, (table) => [
  uniqueIndex("wishlists_user_product_unique").on(table.clerkUserId, table.productId),
  index("wishlists_user_idx").on(table.clerkUserId),
]);

export const enquiries = pgTable("enquiries", {
  id: uuid("id").defaultRandom().primaryKey(),
  productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
  name: varchar("name", { length: 120 }).notNull(),
  email: varchar("email", { length: 254 }).notNull(),
  phone: varchar("phone", { length: 40 }),
  message: text("message").notNull(),
  status: varchar("status", { length: 30 }).notNull().default("new"),
  adminNotes: text("admin_notes"),
  ...timestamps,
}, (table) => [index("enquiries_status_created_idx").on(table.status, table.createdAt)]);

export const feedback = pgTable("feedback", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  email: varchar("email", { length: 254 }).notNull(),
  rating: integer("rating").notNull(),
  message: text("message").notNull(),
  isApproved: boolean("is_approved").notNull().default(false),
  ...timestamps,
}, (table) => [
  index("feedback_approved_created_idx").on(table.isApproved, table.createdAt),
  check("feedback_rating_range_check", sql`${table.rating} between 1 and 5`),
]);

export const projects = pgTable("projects", {
  id: uuid("id").defaultRandom().primaryKey(),
  title: varchar("title", { length: 180 }).notNull(),
  slug: varchar("slug", { length: 200 }).notNull().unique(),
  description: text("description"),
  location: varchar("location", { length: 180 }),
  imageUrl: text("image_url").notNull(),
  isPublished: boolean("is_published").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  ...timestamps,
}, (table) => [index("projects_published_order_idx").on(table.isPublished, table.sortOrder)]);

export const testimonials = pgTable("testimonials", {
  id: uuid("id").defaultRandom().primaryKey(),
  customerName: varchar("customer_name", { length: 120 }).notNull(),
  quote: text("quote").notNull(),
  rating: integer("rating"),
  isApproved: boolean("is_approved").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  ...timestamps,
}, (table) => [
  index("testimonials_approved_order_idx").on(table.isApproved, table.sortOrder),
  check("testimonials_rating_range_check", sql`${table.rating} is null or ${table.rating} between 1 and 5`),
]);

export const shopSettings = pgTable("shop_settings", {
  id: uuid("id").defaultRandom().primaryKey(),
  key: varchar("key", { length: 120 }).notNull().unique(),
  value: jsonb("value").$type<unknown>().notNull(),
  ...timestamps,
});
