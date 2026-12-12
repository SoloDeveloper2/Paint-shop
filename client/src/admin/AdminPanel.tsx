import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ImagePlus, ShieldCheck, Trash2 } from "lucide-react";
import { api } from "../lib/api";

type Image = { url: string; altText: string };
type Product = { id: string; name: string; slug: string; summary?: string | null; description?: string | null; price?: string | null; isPublished?: boolean; images?: Image[] };
type AdminPanelProps = { signed: boolean; getToken: () => Promise<string | null>; name: string };

export default function AdminPanel({ signed, getToken, name }: AdminPanelProps) {
  const [products, setProducts] = useState<Product[]>([]);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState({ name: "", slug: "", summary: "", description: "", price: "" });
  const [images, setImages] = useState<Image[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const uploadCount = useRef(0);

  const load = useCallback(async () => {
    if (!signed) return;
    try {
      const token = await getToken();
      setProducts(await api<Product[]>("/api/admin/products", {}, token));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load products.");
    }
  }, [signed, getToken]);
  useEffect(() => { void load(); }, [load]);

  function reset() {
    setEditing(null);
    setForm({ name: "", slug: "", summary: "", description: "", price: "" });
    setImages([]);
  }
  function edit(product: Product) {
    setEditing(product);
    setForm({ name: product.name, slug: product.slug, summary: product.summary || "", description: product.description || "", price: product.price || "" });
    setImages(product.images || []);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  async function upload(file?: File) {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) {
      setMessage("Choose a JPG, PNG or WebP image under 8 MB.");
      return;
    }
    uploadCount.current += 1;
    setBusy(true);
    setMessage("Uploading photo…");
    try {
      const token = await getToken();
      const uploaded = await api<{ url: string }>("/api/admin/media/upload", { method: "POST", body: file }, token);
      setImages(old => [...old, { url: uploaded.url, altText: form.name || file.name }]);
      setMessage("Photo added. Save the product to keep it.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Photo upload failed.");
    } finally { uploadCount.current = Math.max(0, uploadCount.current - 1); setBusy(uploadCount.current > 0); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return; setBusy(true); setMessage("");
    const body = { ...form, price: form.price ? Number(form.price) : null, images };
    try {
      const token = await getToken();
      await api(editing ? `/api/admin/products/${editing.id}` : "/api/admin/products", { method: editing ? "PATCH" : "POST", body: JSON.stringify(body) }, token);
      setMessage(editing ? "Product updated." : "Product added."); reset(); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save product."); }
    finally { setBusy(false); }
  }
  async function remove(product: Product) {
    if (!window.confirm(`Remove “${product.name}”?`)) return;
    try { const token = await getToken(); await api(`/api/admin/products/${product.id}`, { method: "DELETE" }, token); setMessage("Product removed."); await load(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not remove product."); }
  }
  async function togglePublished(product: Product) {
    try { const token = await getToken(); await api(`/api/admin/products/${product.id}`, { method: "PATCH", body: JSON.stringify({ isPublished: !product.isPublished }) }, token); await load(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Could not update product."); }
  }
  if (!signed) return <div className="admin-gate"><ShieldCheck size={28}/><h1>Administrator sign-in required</h1><p>Sign in with an account added to the administrator list.</p><Link className="button button-dark" to="/login">Sign in <ArrowRight size={16}/></Link></div>;

  return <div className="admin-page admin-products-only"><aside className="admin-sidebar"><span className="eyebrow">COUNTRY PAINTS</span><h2>Shop</h2><button className="active">Products</button><Link to="/">← Back to website</Link></aside><div className="admin-content"><div className="admin-top"><div><span className="eyebrow">PRODUCTS ONLY</span><h1>{editing ? "Edit product" : "Manage products"}</h1></div><span className="admin-user">{name || "Shop admin"}</span></div>{message && <p className="admin-message" role="status">{message}</p>}
    <form className="admin-create" onSubmit={save}><h2>{editing ? "Product details" : "Add a product"}</h2><div className="form-row"><label>Name<input required value={form.name} onChange={event => { const value = event.target.value; setForm(old => ({ ...old, name: value, slug: editing ? old.slug : value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "") })); }}/></label><label>URL slug<input required value={form.slug} onChange={event => setForm(old => ({ ...old, slug: event.target.value }))}/></label><label>Short description<input maxLength={400} value={form.summary} onChange={event => setForm(old => ({ ...old, summary: event.target.value }))} placeholder="Shown on product cards"/></label><label>Price in INR<input type="number" min="0" step="0.01" value={form.price} onChange={event => setForm(old => ({ ...old, price: event.target.value }))} placeholder="Leave blank to show Enquire"/></label><label className="admin-wide">Description<textarea rows={4} value={form.description} onChange={event => setForm(old => ({ ...old, description: event.target.value }))} placeholder="Add or edit the product description"/></label><label className="admin-wide">Product photos<input type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={event => { for (const file of Array.from(event.target.files || [])) void upload(file); event.currentTarget.value = ""; }}/><small>JPG, PNG or WebP · max 8 MB each</small></label><div className="upload-list">{images.map((image, index) => <span className="upload-preview" key={`${image.url}-${index}`}><img src={image.url} alt={image.altText || form.name}/><button type="button" onClick={() => setImages(old => old.filter((_, i) => i !== index))}>Remove photo</button></span>)}</div></div><div className="admin-form-actions"><button className="button button-dark" disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Save product"} <ArrowRight size={16}/></button>{editing && <button type="button" className="admin-action" onClick={reset}>Cancel</button>}</div></form>
    <section className="admin-product-list"><div className="admin-list-heading"><div><span className="eyebrow">YOUR CATALOGUE</span><h2>{products.length} {products.length === 1 ? "product" : "products"}</h2></div></div>{products.length ? products.map(product => <article className="admin-product-row" key={product.id}><div className="admin-product-thumb">{product.images?.[0]?.url ? <img src={product.images[0].url} alt={product.images[0].altText || product.name}/> : <ImagePlus size={20}/>}</div><div className="admin-product-info"><b>{product.name}</b><span>{product.summary || product.description || "No description added yet."}</span></div><span className={`admin-publish-state ${product.isPublished ? "published" : "draft"}`}>{product.isPublished ? "Published" : "Draft"}</span><div className="admin-row-actions"><button className="admin-action" onClick={() => edit(product)}>Edit</button><button className="admin-action" onClick={() => void togglePublished(product)}>{product.isPublished ? "Unpublish" : "Publish"}</button><button className="admin-delete" aria-label={`Remove ${product.name}`} onClick={() => void remove(product)}><Trash2 size={15}/></button></div></article>) : <div className="admin-empty"><ImagePlus size={20}/><span>No products yet. Add one above.</span></div>}</section>
  </div></div>;
}
