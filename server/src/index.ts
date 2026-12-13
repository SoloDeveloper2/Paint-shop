import "dotenv/config";
import express, { type Request, type Response, type NextFunction } from "express";
import { createHash } from "node:crypto";
import cors from "cors";
import helmet from "helmet";
import { clerkMiddleware, getAuth } from "@clerk/express";
import { and, asc, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { env } from "./config/env.js";
import { db } from "./db/client.js";
import { enquiries, feedback, productImages, products, projects, shopSettings, testimonials, users, wishlists } from "./db/schema.js";

const app = express();
app.disable("x-powered-by");
if (env.TRUST_PROXY_HOPS > 0) app.set("trust proxy", env.TRUST_PROXY_HOPS);
app.use(helmet());
app.use(cors({ origin: [env.CLIENT_URL, "https://countrypaints.vercel.app"], credentials: true }));
app.use(express.json({ limit: "1mb" }));
app.use((req, _res, next) => { console.info(`${req.method} ${req.path}`); next(); });
const requestWindows = new Map<string, { start: number; count: number }>();
app.use((req, res, next) => {
  if (req.method === "GET" || req.path === "/api/health") return next();
  const mediaUpload = req.path === "/api/admin/media/upload";
  const bucket = mediaUpload ? "media-upload" : req.path.startsWith("/api/admin") ? "admin" : "write";
  const key = `${req.ip || "unknown"}:${bucket}`;
  const maxRequests = mediaUpload ? 6 : 30;
  const now = Date.now(); const window = requestWindows.get(key);
  if (requestWindows.size > 5_000) for (const [ip, entry] of requestWindows) if (now - entry.start > 60_000) requestWindows.delete(ip);
  if (!window || now - window.start > 60_000) requestWindows.set(key, { start: now, count: 1 });
  else if (++window.count > maxRequests) return res.status(429).json({ error: "Too many requests. Please try again shortly." });
  next();
});
const clerkAuthConfigured = Boolean(env.CLERK_PUBLISHABLE_KEY && env.CLERK_SECRET_KEY);
if (clerkAuthConfigured) app.use(clerkMiddleware());

const publicProduct = async (item: typeof products.$inferSelect) => {
  const images = await db.select().from(productImages).where(eq(productImages.productId, item.id)).orderBy(asc(productImages.sortOrder));
  return { ...item, images };
};
const publicProducts = async (items: typeof products.$inferSelect[]) => {
  if (!items.length) return [];
  const images = await db.select().from(productImages).where(inArray(productImages.productId, items.map(({ id }) => id))).orderBy(asc(productImages.sortOrder));
  const grouped = new Map<string, typeof images>();
  for (const image of images) grouped.set(image.productId, [...(grouped.get(image.productId) ?? []), image]);
  return items.map((item) => ({ ...item, images: grouped.get(item.id) ?? [] }));
};

const asyncRoute = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => Promise.resolve(fn(req, res)).catch(next);
const adminOnly = (req: Request, res: Response, next: NextFunction) => {
  if (!clerkAuthConfigured) return res.status(503).json({ error: "Admin authentication is not configured on the shop API." });
  const userId = getAuth(req).userId;
  if (!userId) return res.status(401).json({ error: "Authentication required" });
  const allowed = env.ADMIN_CLERK_USER_IDS.split(",").map((v) => v.trim()).filter(Boolean);
  if (!allowed.includes(userId)) return res.status(403).json({ error: "Administrator access required" });
  next();
};
const userOnly = (req: Request, res: Response, next: NextFunction) => {
  if (!clerkAuthConfigured) return res.status(503).json({ error: "Authentication is not configured on the shop API." });
  const userId = getAuth(req).userId;
  if (!userId) return res.status(401).json({ error: "Authentication required" });
  void db.insert(users).values({ clerkUserId: userId }).onConflictDoNothing().then(() => next(), next);
};
const text = (max: number) => z.string().trim().min(1).max(max);
const productImageUrl = z.string().max(2048).refine((value) => {
  if (/^\/images\/[A-Za-z0-9][A-Za-z0-9._-]*\.(?:jpe?g|png|webp)$/i.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}, "Use a secure image URL or a file under /images");
const productInput = z.object({
  name: text(180), slug: z.string().trim().min(1).max(200).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  summary: z.string().max(400).optional().nullable(), description: z.string().max(10000).optional().nullable(),
  price: z.number().nonnegative().optional().nullable(), currency: z.string().length(3).default("INR"),
  isAvailable: z.boolean().default(true), isFeatured: z.boolean().default(false), isPublished: z.boolean().default(false),
  availableColours: z.array(z.string().max(80)).default([]), availableSizes: z.array(z.string().max(80)).default([]),
  coverage: z.string().max(180).optional().nullable(), finish: z.string().max(100).optional().nullable(),
  specifications: z.record(z.string(), z.string()).default({}), images: z.array(z.object({ url: productImageUrl, altText: z.string().max(240).optional() })).default([]),
});
const enquiryInput = z.object({ name: text(120), email: z.string().email().max(254).optional().or(z.literal("")), phone: z.string().max(40).optional(), productId: z.string().uuid().optional().nullable(), quantity: z.number().int().positive().max(10000).optional().nullable(), message: text(3000), website: z.string().max(0).optional() }).refine((v) => !!(v.email || v.phone), "Provide an email or phone number");
const feedbackInput = z.object({ name: text(120), email: z.string().email().max(254), rating: z.number().int().min(1).max(5), message: text(2000), website: z.string().max(0).optional() });

app.get("/api/health", asyncRoute(async (_req, res) => {
  await db.execute(sql`select 1`);
  res.json({ status: "ok", service: "country-paints-api", database: "ok" });
}));
app.get("/api/products", asyncRoute(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1); const limit = Math.min(48, Math.max(1, Number(req.query.limit) || 12));
  const filters = [eq(products.isPublished, true)];
  if (req.query.available === "true") filters.push(eq(products.isAvailable, true));
  if (req.query.search) filters.push(or(ilike(products.name, `%${req.query.search}%`), ilike(products.description, `%${req.query.search}%`))!);
  const where = and(...filters);
  const rows = await db.select().from(products).where(where).orderBy(req.query.sort === "price-asc" ? asc(products.price) : req.query.sort === "price-desc" ? desc(products.price) : desc(products.isFeatured), asc(products.sortOrder), asc(products.name)).limit(limit).offset((page - 1) * limit);
  const total = await db.select({ total: count() }).from(products).where(where);
  res.json({ items: await publicProducts(rows), page, limit, total: total[0]?.total ?? 0 });
}));
app.get("/api/products/:slug", asyncRoute(async (req, res) => {
  const [item] = await db.select().from(products).where(and(eq(products.slug, String(req.params.slug)), eq(products.isPublished, true))).limit(1);
  if (!item) return res.status(404).json({ error: "Product not found" });
  res.json(await publicProduct(item));
}));
app.get("/api/projects", asyncRoute(async (_req, res) => res.json(await db.select().from(projects).where(eq(projects.isPublished, true)).orderBy(asc(projects.sortOrder)).limit(12))));
app.get("/api/testimonials", asyncRoute(async (_req, res) => res.json(await db.select().from(testimonials).where(eq(testimonials.isApproved, true)).orderBy(asc(testimonials.sortOrder)).limit(8))));

app.post("/api/enquiries", asyncRoute(async (req, res) => {
  const input = enquiryInput.safeParse(req.body); if (!input.success) return res.status(400).json({ error: "Check the enquiry details", details: input.error.flatten() });
  if (input.data.website) return res.status(202).json({ ok: true });
  const [saved] = await db.insert(enquiries).values({ name: input.data.name, email: input.data.email || "", phone: input.data.phone || null, productId: input.data.productId || null, message: `${input.data.quantity ? `Quantity: ${input.data.quantity}\n` : ""}${input.data.message}` }).returning({ id: enquiries.id });
  res.status(201).json({ ok: true, id: saved.id });
}));
app.post("/api/feedback", asyncRoute(async (req, res) => {
  const input = feedbackInput.safeParse(req.body); if (!input.success) return res.status(400).json({ error: "Check the feedback details", details: input.error.flatten() });
  if (input.data.website) return res.status(202).json({ ok: true });
  if (!env.WEB3FORMS_ACCESS_KEY) return res.status(503).json({ error: "Feedback delivery is not configured yet" });
  const delivery = await fetch("https://api.web3forms.com/submit", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
    body: JSON.stringify({
      access_key: env.WEB3FORMS_ACCESS_KEY,
      name: input.data.name,
      email: input.data.email,
      replyto: input.data.email,
      from_name: "Country Paints",
      rating: input.data.rating,
      message: input.data.message,
      subject: "Country Paints website feedback",
    }),
  });
  const result = await delivery.json().catch(() => null) as { success?: boolean; message?: string } | null;
  if (!delivery.ok || !result?.success) {
    console.warn("Web3Forms feedback delivery failed:", result?.message || delivery.statusText);
    return res.status(502).json({ error: "Feedback could not be delivered. Please check the Web3Forms access key and try again." });
  }
  await db.insert(feedback).values({ name: input.data.name, email: input.data.email, rating: input.data.rating, message: input.data.message });
  res.status(201).json({ ok: true });
}));

app.use("/api/wishlist", userOnly);
app.get("/api/wishlist", asyncRoute(async (req, res) => res.json(await db.select().from(wishlists).where(eq(wishlists.clerkUserId, getAuth(req).userId!)))));
app.post("/api/wishlist", asyncRoute(async (req, res) => {
  const id = z.string().uuid().safeParse(req.body.productId); if (!id.success) return res.status(400).json({ error: "Invalid product" });
  const [item] = await db.insert(wishlists).values({ clerkUserId: getAuth(req).userId!, productId: id.data }).onConflictDoNothing().returning(); res.status(201).json(item ?? { ok: true });
}));
app.delete("/api/wishlist/:productId", asyncRoute(async (req, res) => { await db.delete(wishlists).where(and(eq(wishlists.clerkUserId, getAuth(req).userId!), eq(wishlists.productId, String(req.params.productId)))); res.status(204).end(); }));

app.use("/api/admin", adminOnly);
app.get("/api/admin/access", (_req, res) => res.json({ authorized: true }));
app.post("/api/admin/media/upload", express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: "8mb" }), asyncRoute(async (req, res) => {
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) return res.status(503).json({ error: "Image uploads are not configured yet" });
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) return res.status(415).json({ error: "Upload a JPG, PNG or WebP image." });
  const bytes = req.body as Buffer;
  const format = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? "png"
    : bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? "jpg"
    : bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP" ? "webp" : null;
  const expectedMime = format === "jpg" ? "image/jpeg" : format ? `image/${format}` : null;
  if (!format || req.get("Content-Type") !== expectedMime) return res.status(415).json({ error: "The file must be a valid JPG, PNG or WebP image." });

  const timestamp = Math.floor(Date.now() / 1000);
  const folder = "country-paints";
  const allowedFormats = "jpg,png,webp";
  const signature = createHash("sha1").update(`allowed_formats=${allowedFormats}&folder=${folder}&timestamp=${timestamp}${env.CLOUDINARY_API_SECRET}`).digest("hex");
  const body = new FormData();
  body.append("file", new Blob([new Uint8Array(bytes)], { type: expectedMime }), `product.${format}`);
  body.append("api_key", env.CLOUDINARY_API_KEY);
  body.append("timestamp", String(timestamp));
  body.append("folder", folder);
  body.append("allowed_formats", allowedFormats);
  body.append("signature", signature);
  const uploaded = await fetch(`https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/upload`, { method: "POST", body, signal: AbortSignal.timeout(30_000) });
  const result = await uploaded.json().catch(() => null) as { secure_url?: string; error?: { message?: string } } | null;
  if (!uploaded.ok || typeof result?.secure_url !== "string") {
    console.warn("Cloudinary upload failed:", result?.error?.message || uploaded.statusText);
    return res.status(502).json({ error: "The photo could not be uploaded. Please try again." });
  }
  const url = new URL(result.secure_url);
  if (url.protocol !== "https:" || url.hostname !== "res.cloudinary.com") return res.status(502).json({ error: "The photo service returned an invalid image URL." });
  res.status(201).json({ url: url.toString() });
}));
app.get("/api/admin/products", asyncRoute(async (_req, res) => { const rows = await db.select().from(products).orderBy(desc(products.updatedAt)); res.json(await publicProducts(rows)); }));
app.post("/api/admin/products", asyncRoute(async (req, res) => {
  const parsed = productInput.safeParse(req.body); if (!parsed.success) return res.status(400).json({ error: "Invalid product", details: parsed.error.flatten() });
  const { images, price, ...rest } = parsed.data; const data = { ...rest, ...(price !== undefined ? { price: price === null ? null : String(price) } : {}) }; const [item] = await db.insert(products).values(data).returning();
  if (images.length) await db.insert(productImages).values(images.map((image, i) => ({ productId: item.id, url: image.url, altText: image.altText, isPrimary: i === 0, sortOrder: i })));
  res.status(201).json(await publicProduct(item));
}));
app.patch("/api/admin/products/:id", asyncRoute(async (req, res) => {
  const parsed = productInput.partial().safeParse(req.body); if (!parsed.success) return res.status(400).json({ error: "Invalid product", details: parsed.error.flatten() });
  // Zod 4 applies defaults inside optional fields. A publish-only PATCH can
  // therefore contain defaulted fields (including images: []) that were not
  // sent by the client. Keep only explicitly supplied keys so publishing
  // cannot overwrite or delete the rest of the product.
  const supplied = Object.fromEntries(Object.entries(parsed.data).filter(([key]) => Object.hasOwn(req.body, key)));
  const { images, price, ...rest } = supplied as Partial<typeof parsed.data>;
  const data = { ...rest, ...(price !== undefined ? { price: price === null ? null : String(price) } : {}) };
  const [item] = await db.update(products).set({ ...data, updatedAt: new Date() }).where(eq(products.id, String(req.params.id))).returning();
  if (!item) return res.status(404).json({ error: "Product not found" });
  if (images !== undefined) { await db.delete(productImages).where(eq(productImages.productId, item.id)); if (images.length) await db.insert(productImages).values(images.map((image, i) => ({ productId: item.id, url: image.url, altText: image.altText, isPrimary: i === 0, sortOrder: i }))); }
  res.json(await publicProduct(item));
}));
app.delete("/api/admin/products/:id", asyncRoute(async (req, res) => { await db.delete(products).where(eq(products.id, String(req.params.id))); res.status(204).end(); }));
app.get("/api/admin/enquiries", asyncRoute(async (_req, res) => res.json(await db.select({
  id: enquiries.id,
  productId: enquiries.productId,
  productName: products.name,
  name: enquiries.name,
  email: enquiries.email,
  phone: enquiries.phone,
  message: enquiries.message,
  status: enquiries.status,
  adminNotes: enquiries.adminNotes,
  createdAt: enquiries.createdAt,
  updatedAt: enquiries.updatedAt,
}).from(enquiries).leftJoin(products, eq(enquiries.productId, products.id)).orderBy(desc(enquiries.createdAt)))));
app.patch("/api/admin/enquiries/:id", asyncRoute(async (req, res) => { const v = z.object({ status: z.enum(["new", "contacted", "resolved", "cancelled"]), adminNotes: z.string().max(3000).optional() }).safeParse(req.body); if (!v.success) return res.status(400).json({ error: "Invalid update" }); const [row] = await db.update(enquiries).set({ ...v.data, updatedAt: new Date() }).where(eq(enquiries.id, String(req.params.id))).returning(); if (!row) return res.status(404).json({ error: "Enquiry not found" }); res.json(row); }));
app.get("/api/admin/feedback", asyncRoute(async (_req, res) => res.json(await db.select().from(feedback).orderBy(desc(feedback.createdAt)))));
app.patch("/api/admin/feedback/:id", asyncRoute(async (req, res) => { const v = z.object({ isApproved: z.boolean() }).safeParse(req.body); if (!v.success) return res.status(400).json({ error: "Invalid update" }); const [row] = await db.update(feedback).set(v.data).where(eq(feedback.id, String(req.params.id))).returning(); if (!row) return res.status(404).json({ error: "Feedback not found" }); res.json(row); }));
app.get("/api/admin/projects", asyncRoute(async (_req, res) => res.json(await db.select().from(projects).orderBy(asc(projects.sortOrder)))));
app.post("/api/admin/projects", asyncRoute(async (req, res) => { const v = z.object({ title: text(180), slug: text(200), description: z.string().max(3000).optional(), location: z.string().max(180).optional(), imageUrl: z.string().url(), isPublished: z.boolean().default(false) }).safeParse(req.body); if (!v.success) return res.status(400).json({ error: "Invalid project" }); const [row] = await db.insert(projects).values(v.data).returning(); res.status(201).json(row); }));
app.patch("/api/admin/projects/:id", asyncRoute(async (req, res) => { const v = z.object({ title: text(180).optional(), slug: text(200).optional(), description: z.string().max(3000).nullable().optional(), location: z.string().max(180).nullable().optional(), imageUrl: z.string().url().optional(), isPublished: z.boolean().optional() }).safeParse(req.body); if (!v.success) return res.status(400).json({ error: "Invalid project" }); const [row] = await db.update(projects).set({ ...v.data, updatedAt: new Date() }).where(eq(projects.id, String(req.params.id))).returning(); if (!row) return res.status(404).json({ error: "Project not found" }); res.json(row); }));
app.delete("/api/admin/projects/:id", asyncRoute(async (req, res) => { await db.delete(projects).where(eq(projects.id, String(req.params.id))); res.status(204).end(); }));
app.get("/api/admin/settings", asyncRoute(async (_req, res) => res.json(await db.select().from(shopSettings))));
app.patch("/api/admin/settings", asyncRoute(async (req, res) => { const v = z.object({ key: text(120), value: z.unknown() }).safeParse(req.body); if (!v.success) return res.status(400).json({ error: "Invalid setting" }); const [row] = await db.insert(shopSettings).values(v.data).onConflictDoUpdate({ target: shopSettings.key, set: { value: v.data.value, updatedAt: new Date() } }).returning(); res.json(row); }));

app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
  const status = typeof error === "object" && error !== null && "status" in error && typeof error.status === "number" ? error.status : 500;
  if (status === 413) return response.status(413).json({ error: "Images must be 8 MB or smaller." });
  console.error("API request failed", error instanceof Error ? error.message : "Unknown error");
  response.status(500).json({ error: "The request could not be completed" });
});
export default app;
if (process.env.VERCEL !== "1") app.listen(env.PORT, () => console.info(`Country Paints API listening on port ${env.PORT}`));
