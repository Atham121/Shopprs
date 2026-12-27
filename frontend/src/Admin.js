import { useState, useEffect } from "react";
import "./Admin.css";

const API = process.env.REACT_APP_API_URL || "http://localhost:8000";

// PDF -> image settings. Lower these to save storage, raise them for sharper text.
const PDF_PAGE_WIDTH = 1200; // width in pixels of each converted page
const PDF_JPEG_QUALITY = 0.7; // 0 to 1
const PDFJS_VERSION = "3.11.174";

// Loads the PDF reader library from a CDN only when it is first needed.
const loadPdfJs = () =>
  new Promise((resolve, reject) => {
    if (window.pdfjsLib) return resolve(window.pdfjsLib);
    const script = document.createElement("script");
    script.src = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.min.js`;
    script.onload = () => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.worker.min.js`;
      resolve(window.pdfjsLib);
    };
    script.onerror = () => reject(new Error("Could not load the PDF reader"));
    document.body.appendChild(script);
  });

function Admin() {
  const [token, setToken] = useState(sessionStorage.getItem("admin_token") || "");
  const [passwordInput, setPasswordInput] = useState("");
  const [authError, setAuthError] = useState("");

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError("");
    try {
      const res = await fetch(`${API}/admin-login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: passwordInput }),
      });
      if (res.ok) {
        const data = await res.json();
        sessionStorage.setItem("admin_token", data.token);
        setToken(data.token);
      } else {
        setAuthError("Wrong password.");
      }
    } catch (err) {
      setAuthError("Could not reach server.");
    }
  };

  const emptyForm = {
    shop_name: "",
    category: "",
    area: "",
    title: "",
    description: "",
    discount: "",
    images: [],
    expiry_date: "",
  };

  const [form, setForm] = useState(emptyForm);
  const [offers, setOffers] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [message, setMessage] = useState("");
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState("");

  const [search, setSearch] = useState("");
  const [filterCategory, setFilterCategory] = useState("all");
  const [sortBy, setSortBy] = useState("newest");
  const [page, setPage] = useState(1);
  const itemsPerPage = 10;

  const fetchOffers = () => {
    fetch(`${API}/offers`)
      .then((res) => res.json())
      .then((data) => setOffers(data))
      .catch((err) => console.error(err));
  };

  useEffect(() => {
    fetchOffers();
  }, []);

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleImageUpload = async (e) => {
    const files = Array.from(e.target.files);
    if (files.length === 0) return;

    setUploading(true);
    try {
      const uploadedUrls = [];
      for (const file of files) {
        const formData = new FormData();
        formData.append("file", file);
        const res = await fetch(`${API}/upload-image`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });
        if (res.status === 401) {
          setMessage("Session expired. Please log in again.");
          sessionStorage.removeItem("admin_token");
          setToken("");
          return;
        }
        if (!res.ok) {
          setMessage("Image upload failed.");
          return;
        }
        const data = await res.json();
        uploadedUrls.push(data.image_url);
      }
      setForm((prev) => ({ ...prev, images: [...prev.images, ...uploadedUrls] }));
      setMessage("Image(s) uploaded!");
    } catch (err) {
      setMessage("Image upload failed.");
    } finally {
      setUploading(false);
    }
  };

  const removeImage = (index) => {
    setForm((prev) => ({
      ...prev,
      images: prev.images.filter((_, i) => i !== index),
    }));
  };

  const handlePdfUpload = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;

    setUploading(true);
    setMessage("");
    try {
      const pdfjsLib = await loadPdfJs();
      const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;

      for (let i = 1; i <= pdf.numPages; i++) {
        setProgress(`Converting and uploading page ${i} of ${pdf.numPages}...`);
        const page = await pdf.getPage(i);
        const baseViewport = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: PDF_PAGE_WIDTH / baseViewport.width });

        const canvas = document.createElement("canvas");
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport }).promise;

        const blob = await new Promise((resolve) =>
          canvas.toBlob(resolve, "image/jpeg", PDF_JPEG_QUALITY)
        );
        page.cleanup();
        canvas.width = 0;
        canvas.height = 0;

        const formData = new FormData();
        formData.append("file", blob, `page-${i}.jpg`);
        const res = await fetch(`${API}/upload-image`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });
        if (res.status === 401) {
          setMessage("Session expired. Please log in again.");
          sessionStorage.removeItem("admin_token");
          setToken("");
          return;
        }
        if (!res.ok) throw new Error("Upload failed");
        const data = await res.json();
        setForm((prev) => ({ ...prev, images: [...prev.images, data.image_url] }));
      }
      setMessage(`Added ${pdf.numPages} pages from the PDF.`);
    } catch (err) {
      console.error(err);
      setMessage("PDF conversion failed. Pages uploaded so far are kept in the form.");
    } finally {
      setUploading(false);
      setProgress("");
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const url = editingId ? `${API}/offers/${editingId}` : `${API}/offers`;
    const method = editingId ? "PUT" : "POST";

    const res = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(form),
    });

    if (res.status === 401) {
      setMessage("Session expired. Please log in again.");
      sessionStorage.removeItem("admin_token");
      setToken("");
      return;
    }

    if (res.ok) {
      setMessage(editingId ? "Offer updated!" : "Offer added!");
      setForm(emptyForm);
      setEditingId(null);
      fetchOffers();
    } else {
      setMessage("Error saving offer.");
    }
  };

  const handleEdit = (offer) => {
    setForm({
      shop_name: offer.shop_name,
      category: offer.category,
      area: offer.area || "",
      title: offer.title,
      description: offer.description || "",
      discount: offer.discount || "",
      images: offer.images || [],
      expiry_date: offer.expiry_date || "",
    });
    setEditingId(offer._id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleDelete = async (id) => {
    if (!window.confirm("Delete this offer?")) return;
    const res = await fetch(`${API}/offers/${id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      setMessage("Session expired. Please log in again.");
      sessionStorage.removeItem("admin_token");
      setToken("");
      return;
    }
    if (res.ok) {
      setMessage("Offer deleted.");
      fetchOffers();
    }
  };

  const handleCancel = () => {
    setForm(emptyForm);
    setEditingId(null);
  };

  const categories = ["all", ...new Set(offers.map((o) => o.category).filter(Boolean))];

  let filteredOffers = offers.filter((o) => {
    const matchesSearch =
      o.shop_name.toLowerCase().includes(search.toLowerCase()) ||
      o.title.toLowerCase().includes(search.toLowerCase());
    const matchesCategory = filterCategory === "all" || o.category === filterCategory;
    return matchesSearch && matchesCategory;
  });

  if (sortBy === "newest") {
    filteredOffers = [...filteredOffers].reverse();
  } else if (sortBy === "expiry") {
    filteredOffers = [...filteredOffers].sort(
      (a, b) => new Date(a.expiry_date) - new Date(b.expiry_date)
    );
  } else if (sortBy === "shop") {
    filteredOffers = [...filteredOffers].sort((a, b) =>
      a.shop_name.localeCompare(b.shop_name)
    );
  }

  const totalPages = Math.ceil(filteredOffers.length / itemsPerPage);
  const paginatedOffers = filteredOffers.slice(
    (page - 1) * itemsPerPage,
    page * itemsPerPage
  );

  const badgeClass = (category) => {
    const known = ["supermarket", "hypermarket", "gym", "pharmacy", "restaurant"];
    return known.includes(category) ? `badge badge-${category}` : "badge badge-default";
  };

  if (!token) {
    return (
      <div className="admin-page">
        <h2 className="admin-header">Admin Login</h2>
        <form onSubmit={handleLogin} className="admin-form" style={{ maxWidth: "320px" }}>
          <input
            type="password"
            placeholder="Enter admin password"
            value={passwordInput}
            onChange={(e) => setPasswordInput(e.target.value)}
            required
          />
          <button type="submit" className="btn btn-primary">Login</button>
        </form>
        {authError && <div className="message-banner">{authError}</div>}
      </div>
    );
  }

  return (
    <div className="admin-page">
      <h2 className="admin-header">{editingId ? "Edit Offer" : "Add a New Offer"}</h2>

      <form onSubmit={handleSubmit} className="admin-form">
        <input name="shop_name" placeholder="Shop Name" value={form.shop_name} onChange={handleChange} required />
        <select name="category" value={form.category} onChange={handleChange} required>
          <option value="">Select Category</option>
          <option value="supermarket">Supermarket</option>
          <option value="hypermarket">Hypermarket</option>
          <option value="gym">Gym</option>
          <option value="pharmacy">Pharmacy</option>
          <option value="restaurant">Restaurant</option>
        </select>
        <select name="area" value={form.area} onChange={handleChange} required>
          <option value="">Select Area</option>
          <option value="muweilah">Muweilah</option>
          <option value="abu shagara">Abu Shagara</option>
          <option value="rolla">Rolla</option>
          <option value="sharjah corniche">Sharjah Corniche</option>
        </select>
        <input name="title" placeholder="Offer Title" value={form.title} onChange={handleChange} required />
        <input name="description" placeholder="Description" value={form.description} onChange={handleChange} />
        <input name="discount" placeholder="Discount (e.g. 20%)" value={form.discount} onChange={handleChange} />
        <div>
          <input type="file" accept="image/*" multiple onChange={handleImageUpload} disabled={uploading} />
          <p style={{ fontSize: "0.8rem", color: "#888", margin: "0.6rem 0 0.2rem" }}>
            Or upload a PDF flyer (each page becomes an image):
          </p>
          <input type="file" accept="application/pdf" onChange={handlePdfUpload} disabled={uploading} />
          {uploading && (
            <p style={{ fontSize: "0.85rem", color: "#999" }}>{progress || "Uploading..."}</p>
          )}
          {form.images.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginTop: "0.5rem" }}>
              {form.images.map((url, i) => (
                <div key={i} style={{ position: "relative" }}>
                  <img
                    src={url}
                    alt={`preview-${i}`}
                    style={{ width: "70px", height: "70px", objectFit: "cover", borderRadius: "8px" }}
                  />
                  <button
                    type="button"
                    onClick={() => removeImage(i)}
                    style={{
                      position: "absolute", top: "-6px", right: "-6px",
                      background: "#FF6B4A", color: "#fff", border: "none",
                      borderRadius: "50%", width: "20px", height: "20px",
                      cursor: "pointer", fontSize: "12px", lineHeight: 1,
                    }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div>
          <input
            type="date"
            name="expiry_date"
            value={form.expiry_date}
            onChange={handleChange}
          />
          {form.expiry_date && form.expiry_date < new Date().toISOString().split("T")[0] && (
            <p style={{ color: "#FF6B4A", fontSize: "0.8rem", marginTop: "0.3rem" }}>
              ⚠️ This date has already passed.
            </p>
          )}
        </div>
        <div className="form-actions">
          <button type="submit" className="btn btn-primary">
            {editingId ? "Update Offer" : "Add Offer"}
          </button>
          {editingId && (
            <button type="button" className="btn btn-cancel" onClick={handleCancel}>
              Cancel
            </button>
          )}
        </div>
      </form>

      {message && <div className="message-banner">{message}</div>}

      <h3 className="section-title">Existing Offers ({filteredOffers.length})</h3>

      <div className="controls-bar">
        <input
          placeholder="Search by shop or title..."
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
        <select value={filterCategory} onChange={(e) => { setFilterCategory(e.target.value); setPage(1); }}>
          {categories.map((cat) => (
            <option key={cat} value={cat}>{cat}</option>
          ))}
        </select>
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
          <option value="newest">Newest first</option>
          <option value="expiry">Expiry date</option>
          <option value="shop">Shop name (A-Z)</option>
        </select>
      </div>

      {paginatedOffers.map((offer) => (
        <div key={offer._id} className="offer-card">
          <div className="offer-info" style={{ display: "flex", alignItems: "center", gap: "0.8rem" }}>
            {offer.images && offer.images[0] && (
              <img src={offer.images[0]} alt={offer.shop_name} style={{ width: "50px", height: "50px", objectFit: "cover", borderRadius: "8px" }} />
            )}
            <div>
              <strong>{offer.shop_name}</strong> — {offer.title}{" "}
              <em style={{ fontSize: "0.8rem", color: "#888" }}>({offer.area})</em>
              <span className={badgeClass(offer.category)}>{offer.category}</span>
            </div>
          </div>
          <div>
            <button className="btn btn-edit" onClick={() => handleEdit(offer)}>Edit</button>
            <button className="btn btn-delete" onClick={() => handleDelete(offer._id)}>Delete</button>
          </div>
        </div>
      ))}

      {totalPages > 1 && (
        <div className="pagination-bar">
          <button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {page} of {totalPages}</span>
          <button disabled={page === totalPages} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </div>
  );
}

export default Admin;