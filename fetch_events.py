import json, urllib.request, sys

url = "https://gamma-api.polymarket.com/events?limit=500&closed=false&active=true&order=volume&ascending=false"
req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (polymarket-3d)"})
with urllib.request.urlopen(req, timeout=30) as r:
    data = json.load(r)

simplified = []
for e in data:
    # primary tag
    tags = e.get("tags") or []
    primary_tag = tags[0]["label"] if tags else "Other"
    # outcome probability from first market (top outcome)
    prob = None
    markets = e.get("markets") or []
    top_yes = None
    if markets:
        try:
            prices = json.loads(markets[0].get("outcomePrices", "[]"))
            outcomes = json.loads(markets[0].get("outcomes", "[]"))
            if prices and outcomes:
                # find 'Yes' or first
                for i, o in enumerate(outcomes):
                    if o.lower() == "yes":
                        top_yes = float(prices[i])
                        break
                if top_yes is None:
                    top_yes = float(prices[0])
        except Exception:
            pass
    simplified.append({
        "id": e.get("id"),
        "slug": e.get("slug"),
        "title": e.get("title", "")[:140],
        "icon": e.get("icon"),
        "image": e.get("image"),
        "volume": float(e.get("volume") or 0),
        "liquidity": float(e.get("liquidity") or 0),
        "volume24hr": float(e.get("volume24hr") or 0),
        "openInterest": float(e.get("openInterest") or 0),
        "endDate": e.get("endDate"),
        "tag": primary_tag,
        "allTags": [t.get("label") for t in tags[:5]],
        "numMarkets": len(markets),
        "prob": top_yes,
        "featured": bool(e.get("featured")),
        "commentCount": int(e.get("commentCount") or 0),
    })

out = {
    "generatedAt": __import__("datetime").datetime.utcnow().isoformat() + "Z",
    "count": len(simplified),
    "events": simplified,
}

path = "/home/ubuntu/Desktop/polymarket-3d/data/events.json"
with open(path, "w") as f:
    json.dump(out, f, ensure_ascii=False, indent=1)

print(f"wrote {len(simplified)} events -> {path}")
# distinct tags
from collections import Counter
c = Counter(x["tag"] for x in simplified)
print("tag counts:", c.most_common(20))
