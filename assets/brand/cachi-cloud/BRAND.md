# CaChi Cloud brand

**Name:** CaChi Cloud. **Short name:** C3 (Ca·Chi·Cloud — three Cs), always shown beside the full name, never
instead of it.

## The mark

An open orbit ring with its satellite (the dot at the top right), around an **octagon that carries "C3"**. The ring
says cloud and connection; the octagon gives it a solid, engineered core, and teaches people the short name every
time they see the logo. The letters are Manrope ExtraBold, converted to outlines, so the mark never depends on a font.

**Size rule:** "C3" can't be read below about **40 px** (or 1 cm in print). Smaller marks — the website header,
browser tabs, the portals' sidebar, the ID card — use the **small mark**: the same ring and a bolder octagon
without letters. Where the small mark sits beside the name, keep the separate "C3" tag next to the name.

## Ownership

The CaChi Cloud mark, app icon and lockup in this folder are original designs, drawn from scratch for CaChi Cloud.
The first mark was recorded in this repository on 28 September 2026; the octagon with "C3" replaced its solid
centre in October 2026 (see the git history).

© 2026 CaChi Cloud. All rights reserved. The name, the short name "C3", the mark and the brand's appearance are
names and marks CaChi Cloud uses in trade; see the legal notice on the website.

**Before registering the trademark:** ask the trademark agent to check two things specifically —

- the **mark**: a ring with a small dot on it is close in idea to Ionic's logo. The octagon with "C3" in the
  centre makes ours clearly different (a web search in October 2026 found no "C3 in an octagon" mark), but the
  agent should confirm; and
- **"C3"** on its own, which C3 AI uses in software, and "C3 Micro-Cloud" uses for an education product.

Register with the Nigerian Trademarks Registry in class 9 (software) and class 42 (software and SaaS services).

## Files

| File | Use it for |
| --- | --- |
| `cachi-cloud-lockup.svg` / `png/cachi-cloud-lockup.png` | Letterheads, documents, slides |
| `cachi-cloud-lockup-white.svg` / `png/cachi-cloud-lockup-white.png` | The same, on dark or photo backgrounds |
| `cachi-cloud-mark.svg` / `png/cachi-cloud-mark-1024.png` | The mark alone, where the name is already nearby |
| `cachi-cloud-mark-white.svg` / `png/cachi-cloud-mark-white-1024.png` | The mark on dark backgrounds |
| `cachi-cloud-mark-small.svg` | The mark under 40 px (no letters) |
| `cachi-cloud-app-icon.svg` / `png/cachi-cloud-app-icon-1024.png` | App icons and anything 40 px or larger |
| `cachi-cloud-app-icon-small.svg` | Small app icons; the website's favicon (`public/favicon.svg`) |
| `png/cachi-cloud-profile-picture-1024.png` | WhatsApp, Facebook, Instagram, LinkedIn, X profile pictures (safe for a circle crop) |

The website and portals draw the mark from `src/brand.ts` (the shapes) through `src/components/Mark.tsx`, so a
change there reaches every page.

The SVGs are the masters and stay sharp at any size. Use the PNGs where SVG isn't accepted.

## Colours

| Colour | Hex | Where |
| --- | --- | --- |
| CaChi blue | `#075be8` | The mark, buttons, links |
| Deep blue | `#003cb9` | Hover and pressed states |
| Ink | `#0a1733` | Text, the name in the lockup |
| Navy | `#061a43` | Dark panels, portal sidebars |
| Ice | `#eff5ff` | Light panels |

## Type

- **Manrope** (bold) for the name and headings.
- **Manrope ExtraBold** for "C3" inside the octagon (as outlines).
- **DM Mono** for the C3 tag beside the name, labels and figures.

Both are under the SIL Open Font License: free to use commercially, including in logos.

## Do

- Keep clear space around the mark of at least the width of the satellite dot.
- Use the small mark (no letters) below 40 px.
- Use the blue mark on white or light backgrounds, the white mark on blue, navy or photos.

## Don't

- Stretch, rotate, recolour (other than blue or white), outline or add effects to the mark.
- Rearrange the mark's parts, fill the octagon, or swap the letters for a different font.
- Show "C3" larger than, or without, "CaChi Cloud" in writing — the mark itself is the one place "C3" stands alone.

## QR code

`qr/` holds a QR code that opens **https://cachicloud.com**, checked to scan at full size and when printed small:

| File | Use |
| --- | --- |
| `cachicloud-qr.svg` | With the logo in the middle. Vector: send this one to printers (any size). |
| `cachicloud-qr.png` | The same, 2048 × 2048 px, for documents, slides and social posts. |
| `cachicloud-qr-plain.svg` / `.png` | Without the logo, for very small prints or poor-quality printing. |
| `cachicloud-qr-card.png` | A ready-made card (1200 × 1600 px): logo, the code, "Scan to visit us" and the address. |

Print the code at least 2 cm wide, dark on a light background, and leave the white border around it.

