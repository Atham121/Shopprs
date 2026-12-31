import { useState, useEffect } from "react";
import { Routes, Route, Link } from "react-router-dom";
import Admin from "./Admin";
import "./App.css";

const API = process.env.REACT_APP_API_URL || "http://localhost:8000";
const PAGE_SIZE = 12;

function buildQuery({ page, category, area, search, sort }) {
  const params = new URLSearchParams({ page, limit: PAGE_SIZE, sort });
  if (category !== "all") params.set("category", category);
  if (area !== "all") params.set("area", area);
  if (search.trim()) params.set("search", search.trim());
  return params.toString();
}

function Home() {
  const [offers, setOffers] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [categories, setCategories] = useState([]);
  const [areas, setAreas] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedArea, setSelectedArea] = useState("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sortBy, setSortBy] = useState("newest");
  const [galleryImages, setGalleryImages] = useState(null);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Filter buttons come from the server, so they cover all offers, not just the loaded page
  useEffect(() => {
    fetch(`${API}/filters`)
      .then((res) => res.json())
      .then((data) => {
        setCategories(data.categories || []);
        setAreas(data.areas || []);
      })
      .catch(() => {});
  }, [attempt]);

  // Wait a moment after typing before asking the server
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 400);
    return () => clearTimeout(timer);
  }, [search]);

  // Load the first page whenever a filter, search or sort changes
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    setMoreError(false);
    const query = buildQuery({
      page: 1,
      category: selectedCategory,
      area: selectedArea,
      search: debouncedSearch,
      sort: sortBy,
    });
    fetch(`${API}/browse?${query}`)
      .then((res) => {
        if (!res.ok) throw new Error("Request failed");
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        setOffers(data.items);
        setTotal(data.total);
        setPage(data.page);
        setPages(data.pages);
        setHasLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCategory, selectedArea, debouncedSearch, sortBy, attempt]);

  const loadMore = () => {
    setLoadingMore(true);
    setMoreError(false);
    const query = buildQuery({
      page: page + 1,
      category: selectedCategory,
      area: selectedArea,
      search: debouncedSearch,
      sort: sortBy,
    });
    fetch(`${API}/browse?${query}`)
      .then((res) => {
        if (!res.ok) throw new Error("Request failed");
        return res.json();
      })
      .then((data) => {
        setOffers((prev) => [...prev, ...data.items]);
        setTotal(data.total);
        setPage(data.page);
        setPages(data.pages);
      })
      .catch(() => setMoreError(true))
      .finally(() => setLoadingMore(false));
  };

  return (
    <div className="home-page">
      <input
        placeholder="Search by shop or offer title..."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="search-bar"
      />

      <div className="filter-bar">
        {["all", ...categories].map((cat) => (
          <button
            key={cat}
            onClick={() => setSelectedCategory(cat)}
            className={`filter-btn ${selectedCategory === cat ? "active" : ""}`}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="filter-bar">
        {["all", ...areas].map((area) => (
          <button
            key={area}
            onClick={() => setSelectedArea(area)}
            className={`filter-btn ${selectedArea === area ? "active" : ""}`}
          >
            {area}
          </button>
        ))}
      </div>

      <div className="sort-bar">
        <label>Sort by: </label>
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
          <option value="newest">Newest first</option>
          <option value="expiry">Expiring soon</option>
          <option value="shop">Shop name (A-Z)</option>
        </select>
      </div>

      {loading ? (
        <div className="status-box">
          <div className="spinner"></div>
          <p>
            {hasLoaded
              ? "Loading offers..."
              : "Loading offers... the server may take up to a minute to wake up on the first visit."}
          </p>
        </div>
      ) : error ? (
        <div className="status-box">
          <p>Couldn't reach the server.</p>
          <button className="filter-btn active" onClick={() => setAttempt((a) => a + 1)}>
            Try again
          </button>
        </div>
      ) : offers.length === 0 ? (
        <div className="empty-state">No offers found — try a different search or filter.</div>
      ) : (
        <>
          <div className="offers-grid">
            {offers.map((offer) => (
              <div
                key={offer._id}
                className="offer-tile"
                onClick={() => {
                  if (offer.images && offer.images.length > 0) {
                    setGalleryImages(offer.images);
                    setGalleryIndex(0);
                  }
                }}
                style={{ cursor: offer.images && offer.images.length > 0 ? "pointer" : "default" }}
              >
                {offer.images && offer.images[0] && (
                  <img
                    src={offer.images[0]}
                    alt={offer.shop_name}
                    style={{ width: "100%", height: "140px", objectFit: "cover", borderRadius: "10px", marginBottom: "0.6rem" }}
                  />
                )}
                {offer.discount && <div className="discount-tag">{offer.discount}</div>}
                <h3>{offer.shop_name}</h3>
                <p className="offer-title">{offer.title}</p>
                {offer.description && <p>{offer.description}</p>}
                <span className="category-tag">{offer.category}</span>{" "}
                <span className="category-tag">{offer.area}</span>
                {offer.expiry_date && (
                  <p className="expiry-note">Expires {offer.expiry_date}</p>
                )}
              </div>
            ))}
          </div>

          <div className="load-more-box">
            <p className="result-count">
              Showing {offers.length} of {total} offers
            </p>
            {page < pages && (
              <button className="filter-btn active" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? "Loading..." : "Load more"}
              </button>
            )}
            {moreError && <p className="result-count">Couldn't load more offers. Please try again.</p>}
          </div>
        </>
      )}

      {galleryImages && (
        <div
          onClick={() => setGalleryImages(null)}
          style={{
            position: "fixed",
            top: 0, left: 0, right: 0, bottom: 0,
            background: "rgba(0,0,0,0.85)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            cursor: "zoom-out",
          }}
        >
          <img
            src={galleryImages[galleryIndex]}
            alt="enlarged"
            style={{ maxWidth: "85%", maxHeight: "80%", borderRadius: "12px", boxShadow: "0 0 30px rgba(0,0,0,0.5)" }}
          />

          {galleryImages.length > 1 && (
            <>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setGalleryIndex((galleryIndex - 1 + galleryImages.length) % galleryImages.length);
                }}
                style={{
                  position: "absolute", left: "20px", top: "50%", transform: "translateY(-50%)",
                  background: "#fff", border: "none", borderRadius: "50%",
                  width: "44px", height: "44px", fontSize: "1.3rem", cursor: "pointer",
                }}
              >
                ‹
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setGalleryIndex((galleryIndex + 1) % galleryImages.length);
                }}
                style={{
                  position: "absolute", right: "20px", top: "50%", transform: "translateY(-50%)",
                  background: "#fff", border: "none", borderRadius: "50%",
                  width: "44px", height: "44px", fontSize: "1.3rem", cursor: "pointer",
                }}
              >
                ›
              </button>
              <div style={{ position: "absolute", bottom: "20px", color: "#fff", fontFamily: "Fredoka, sans-serif" }}>
                {galleryIndex + 1} / {galleryImages.length}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function App() {
  return (
    <div>
      <nav className="site-nav">
        <h2>🛍️ Local Offers</h2>
        <Link to="/">Home</Link>
        <Link to="/admin">Admin</Link>
      </nav>

      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/admin" element={<Admin />} />
      </Routes>
    </div>
  );
}

export default App;