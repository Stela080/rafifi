# 📚 Rafifi

**Your home library, always in your pocket.**

Rafifi is a browser app for people who own physical books. It keeps track of what is on your shelf, what you have read, what you want to buy, and who borrowed your books. It can also compare your library with a friend's to see how well your reading tastes match.

## Why Rafifi?

Apps like Goodreads track *what you read*. Rafifi tracks **your real bookshelf**:

- 📚 **My shelf**: the books you actually own. Add them by searching or by **scanning the barcode** on the back cover.
- ✅ **Read**: ratings, finish dates, notes and favourite quotes, plus yearly stats.
- 🛒 **Want to buy**: a shopping list for the bookstore, so you never buy a book you already own. Tap **"I bought it!"** and it moves to your shelf.
- 🤝 **Loans**: who has your book and since when. After 30 days Rafifi reminds you and writes a polite message you can send to your friend. It also tracks books you borrowed from others.
- ⭐ **Must-reads**: curated reading lists (Greek classics, world classics, theatre, short reads) with progress bars.
- 👯 **Book buddy**: share your **reading card** as a link. Your friend opens it and sees:
  - your **match score** (%)
  - books you can **borrow from each other** (one owns it, the other wants it)
  - books they **recommend** to you (rated 4★ or more, not read by you)
  - books you both want, so you can buy one and swap

No sign-up needed: everything is stored on your own device, and you can export a backup at any time.

## Try it

1. Open the app and tap **"✨ Δοκίμασε με δείγμα"** (try with sample books).
2. Open the **Buddy** tab and tap **"Δοκίμασε με μια φίλη-δείγμα"** to see a match with a sample friend.

## How it works

- Plain **HTML, CSS and JavaScript**, with no frameworks and no build step.
- Book details and covers come from the free **Google Books API**.
- Barcode scanning uses the browser's **BarcodeDetector API** (Chrome on Android, macOS and ChromeOS). Elsewhere you can type the ISBN.
- Data is saved in **localStorage**. Buddy cards are compressed into the link itself (`CompressionStream`), so no server is needed.
- The must-read lists live in `data.js` and are easy to edit.

## Run locally

Open `index.html` in a browser, or serve the folder:

```bash
python3 -m http.server
```

## Files

| File | What it does |
|------|--------------|
| `index.html` | Page structure |
| `style.css` | Design (light & dark mode, mobile first) |
| `app.js` | All app logic |
| `data.js` | Curated must-read lists |
