"""Server-rendered metadata for direct product links."""

import html
import os
import re
from urllib.parse import urlsplit

from catalog import THEMES


def decorate(page, product, brand, approved):
    raw_origin = os.getenv("MALL_PUBLIC_ORIGIN", "").rstrip("/")
    url = urlsplit(raw_origin)
    origin = (
        raw_origin
        if url.scheme == "https"
        and url.hostname
        and not (url.username or url.password or url.path or url.query or url.fragment)
        else ""
    )
    title = html.escape(product["name"] + " · " + THEMES[brand][0])
    desc = html.escape(
        product["composition"] + " · " + product["weight"] + " · " + product["serve"]
    )
    tags = [
        "<title>" + title + "</title>",
        '<meta property="og:title" content="' + title + '">',
        '<meta property="og:type" content="product">',
        '<meta property="og:description" content="' + desc + '">',
    ]
    if not (product.get("photo") or "").startswith("mix:"):
        tags.append(
            '<meta property="og:image" content="'
            + html.escape(origin)
            + "/assets/pack-"
            + brand
            + "-"
            + product["id"]
            + '-620.webp">'
        )
    if origin:
        canonical = html.escape(origin) + "/stores/" + brand + "/item/" + product["id"]
        tags.extend(
            [
                '<link rel="canonical" href="' + canonical + '">',
                '<meta property="og:url" content="' + canonical + '">',
            ]
        )
        if approved:
            page = page.replace("noindex,nofollow", "index,follow")
    page = re.sub(
        r'(<meta\s+name="description"\s+content=")[^"]*', lambda m: m[1] + desc, page
    )
    return page.replace("<title>고운밭 · 제철 상점</title>", "\n".join(tags))
