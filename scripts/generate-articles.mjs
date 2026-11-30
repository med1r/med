import fs from "node:fs/promises";

const SITE = "https://med1r.github.io/med/";
const API_URL = process.env.SUPABASE_URL;
const API_KEY = process.env.SUPABASE_ANON_KEY;

if (!API_URL || !API_KEY) {
  throw new Error("Missing SUPABASE_URL or SUPABASE_ANON_KEY GitHub Actions secrets.");
}

const endpoint = new URL("/rest/v1/articles", API_URL);
endpoint.searchParams.set("select", "id,title,category,summary,content,images,video_urls,published_at");
endpoint.searchParams.set("order", "published_at.desc");

const response = await fetch(endpoint, {
  headers: { apikey: API_KEY, Authorization: `Bearer ${API_KEY}` }
});
if (!response.ok) {
  const details = await response.text();
  throw new Error(`Supabase request failed (${response.status}): ${details}`);
}
const articles = await response.json();
if (!Array.isArray(articles)) throw new Error("Supabase response was not an article array.");

function slugify(title) {
  return String(title || "article").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "").slice(0, 90) || "article";
}
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[ch]));
}
function safeRichHtml(input) {
  // Allow the same basic editorial formatting used by the EI+ editor.
  const allowed = new Set(["p","br","strong","b","em","i","u","h1","h2","h3","ul","ol","li","blockquote","a","span","font","div"]);
  let html = String(input || "");
  // Remove raw storage-file links that appear as technical UUID filenames beside images.
  html = html.replace(/<a\b[^>]*href\s*=\s*(["'])[^"']+\.(?:png|jpe?g|gif|webp|svg)(?:\?[^"']*)?\1[^>]*>\s*[\w-]{8,}\.(?:png|jpe?g|gif|webp|svg)\s*<\/a>/gi, "");
  html = html.replace(/<(script|style|iframe|object|embed|form)[\s\S]*?<\/\1\s*>/gi, "");
  html = html.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  html = html.replace(/\s+(srcdoc|formaction)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  html = html.replace(/javascript\s*:/gi, "");
  return html.replace(/<\/?([a-z0-9-]+)\b([^>]*)>/gi, (whole, tag, attrs) => {
    const name = tag.toLowerCase();
    if (!allowed.has(name)) return "";
    if (whole.startsWith("</")) return `</${name}>`;
    let safeAttrs = "";
    if (name === "a") {
      const href = attrs.match(/\bhref\s*=\s*(["'])(.*?)\1/i);
      if (href && /^(https?:|mailto:)/i.test(href[2])) safeAttrs += ` href="${esc(href[2])}" rel="noopener noreferrer" target="_blank"`;
    }
    const style = attrs.match(/\bstyle\s*=\s*(["'])(.*?)\1/i);
    if (style) {
      const safe = style[2].split(";").map(x => x.trim())
        .filter(x => /^(color|background-color|font-family|font-size|text-align)\s*:\s*[-#(),.%\w\s]+$/i.test(x))
        .join("; ");
      if (safe) safeAttrs += ` style="${esc(safe)}"`;
    }
    return `<${name}${safeAttrs}>`;
  });
}
function dateLabel(value) {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-GB", {year:"numeric",month:"long",day:"numeric",timeZone:"UTC"});
}
function renderImages(images) {
  if (!Array.isArray(images)) return "";
  return images.map(img => {
    const url = typeof img === "string" ? img : (img?.url || img?.data);
    const rawAlt = typeof img === "object" ? (img.alt || img.description || "") : "";
    const alt = /\\.(png|jpe?g|gif|webp|svg)$/i.test(rawAlt) ? "" : rawAlt;
    if (!url || !/^https?:\\/\\//i.test(url)) return "";
    return `<figure class="article-figure"><img src="${esc(url)}" alt="${esc(alt || "Medical illustration")}" loading="lazy"></figure>`;
  }).join("");
}
function renderVideos(videos) {
  if (!Array.isArray(videos)) return "";
  return videos.map(raw => {
    const u = String(raw || "");
    const yt = u.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
    if (yt) return `<div class="video"><iframe src="https://www.youtube-nocookie.com/embed/${esc(yt[1])}" title="EI+ video" loading="lazy" allowfullscreen></iframe></div>`;
    if (/^https:\/\/(www\.)?vimeo\.com\/\d+/i.test(u)) {
      const id = u.match(/vimeo\.com\/(\d+)/)?.[1];
      if (id) return `<div class="video"><iframe src="https://player.vimeo.com/video/${esc(id)}" title="EI+ video" loading="lazy" allowfullscreen></iframe></div>`;
    }
    return `<p><a href="${esc(u)}" rel="noopener noreferrer" target="_blank">Watch video</a></p>`;
  }).join("");
}
function page(article) {
  const id = String(article.id || "");
  const title = String(article.title || "EI+ Article");
  const description = String(article.summary || "").slice(0, 300);
  const canonical = `${SITE}articles/${slugify(title)}-${id.slice(0,8)}.html`;
  const content = safeRichHtml(article.content || "");
  const shareUrl = canonical;
  const published = article.published_at ? new Date(article.published_at).toISOString() : "";
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} | EI+ Medical Robotics &amp; Healthcare Innovation</title>
<meta name="description" content="${esc(description)}"><link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="article"><meta property="og:site_name" content="EI+ Medical Robotics &amp; Healthcare Innovation">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(canonical)}">
<meta name="twitter:card" content="summary">
${published ? `<meta property="article:published_time" content="${esc(published)}">` : ""}
<style>
:root{color-scheme:dark;--bg:#08111f;--panel:#101d30;--text:#edf4ff;--muted:#a9bad0;--accent:#70c8ff}
*{box-sizing:border-box}body{margin:0;background:linear-gradient(145deg,#07101d,#0d1b2c);color:var(--text);font:16px/1.75 Arial,sans-serif}
header,main,footer{max-width:900px;margin:auto;padding:22px}header{border-bottom:1px solid #26384e}
.brand{font-weight:800;letter-spacing:2px;color:var(--accent);text-decoration:none;font-size:22px}
main{padding-top:36px;padding-bottom:60px}.meta{color:var(--muted);font-size:14px}h1{font-size:clamp(30px,5vw,46px);line-height:1.15;margin:12px 0 18px}
.summary{font-size:19px;color:#c5d5e8;margin-bottom:26px}.article-content{font-size:17px}.article-content img,figure img{max-width:100%;height:auto;border-radius:12px}.article-content a,a{color:var(--accent)}
figure{margin:26px auto}.article-figure{max-width:780px;text-align:center}.article-content img,.article-figure img{display:block;width:auto;max-width:100%;max-height:620px;height:auto;object-fit:contain;margin:24px auto;border-radius:12px;box-shadow:0 8px 28px rgba(0,0,0,.18)}.article-content figure{max-width:780px}.share{display:flex;gap:10px;flex-wrap:wrap;margin:24px 0}
button,.back{border:1px solid #36506d;background:#172b43;color:white;padding:11px 16px;border-radius:8px;cursor:pointer;text-decoration:none;font-weight:600}
button:hover,.back:hover{background:#23415f}.video{position:relative;aspect-ratio:16/9;margin:24px 0}.video iframe{position:absolute;width:100%;height:100%;border:0;border-radius:12px}
footer{border-top:1px solid #26384e;color:var(--muted);font-size:13px}
</style></head><body>
<header><a class="brand" href="${SITE}">EI+</a><div>Medical Robotics &amp; Healthcare Innovation</div></header>
<main><div class="meta">${esc(article.category || "Medical innovation")}${article.published_at ? " · " + esc(dateLabel(article.published_at)) : ""}</div>
<h1>${esc(title)}</h1><p class="summary">${esc(description)}</p>
<div class="share"><button type="button" id="facebook">Share on Facebook</button><button type="button" id="copy">Copy article link</button><span id="status" aria-live="polite"></span></div>
<article class="article-content">${content}${renderImages(article.images)}${renderVideos(article.video_urls)}</article>
<div class="share"><a class="back" href="${SITE}#blog">← Back to EI+</a></div></main>
<footer>EI+ — Medical Robotics &amp; Healthcare Innovation</footer>
<script>
const articleUrl=${JSON.stringify(shareUrl)};
document.getElementById("facebook").addEventListener("click",()=>window.open("https://www.facebook.com/sharer/sharer.php?u="+encodeURIComponent(articleUrl),"_blank","noopener,noreferrer,width=700,height=600"));
document.getElementById("copy").addEventListener("click",async()=>{const s=document.getElementById("status");try{await navigator.clipboard.writeText(articleUrl);s.textContent="Link copied."}catch(e){s.textContent=articleUrl}});
</script></body></html>`;
}

const outDir = new URL("../articles/", import.meta.url);
await fs.rm(outDir, { recursive: true, force: true });
await fs.mkdir(outDir, { recursive: true });
const sitemap = [`<?xml version="1.0" encoding="UTF-8"?>`,
`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">`,
`<url><loc>${SITE}</loc></url>`];
for (const article of articles) {
  if (!article.id || !article.title) continue;
  const filename = `${slugify(article.title)}-${String(article.id).slice(0,8)}.html`;
  await fs.writeFile(new URL(filename, outDir), page(article), "utf8");
  sitemap.push(`<url><loc>${esc(SITE + "articles/" + filename)}</loc>${article.published_at ? `<lastmod>${new Date(article.published_at).toISOString().slice(0,10)}</lastmod>` : ""}</url>`);
}
sitemap.push("</urlset>");
await fs.writeFile(new URL("../sitemap.xml", import.meta.url), sitemap.join("\n"), "utf8");
console.log(`Generated ${articles.length} article pages and sitemap.xml`);
