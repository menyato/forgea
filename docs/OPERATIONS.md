# Running Forgea day to day

How to record everything the studio does on forgea-lab.com, so stock, costs, money and history
stay right. Every screen is in the **Dashboard** (top bar, once signed in with your Forgea
Google account).

The Dashboard opens on **Needs attention**: what is waiting (orders to confirm, requests to
quote, unpaid invoices, low stock…), each card opening its list. The row of buttons above the
cards starts the everyday jobs in one click: New quotation, New lead, Plan a print run, Printed
for the studio, Failed print, Spools received, Vendor bill, New product.

## 1. Set up once (and when something changes)

| What                                                         | Where                                                            | Why it matters                                                                                                                                                                                                          |
| ------------------------------------------------------------ | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Your printers: name, watts, what it cost, the hours it lasts | Orders → Configuration → **Printers** (entered once, only there) | Print runs take their electricity and wear from the printer they ran on.                                                                                                                                                |
| Which printer prices come from, and the electricity price    | Settings → **Pricing** → Printer time                            | Every price counts that printer's wear (price ÷ hours) and power; change the printer and prices follow.                                                                                                                 |
| Default profit (a % of cost or a fixed amount)               | Settings → **Pricing**                                           | What the shop adds on top of the cost.                                                                                                                                                                                  |
| What prices round to ($1.00: whole dollars)                  | Settings → **Pricing** → Your profit                             | $4.70 sells at $5, $4.40 at $4. Set 0.01 to keep cents.                                                                                                                                                                 |
| Deposit                                                      | Settings → **Pricing** → Deposit                                 | **Ask for a deposit** (untick to turn it off), its %, **On orders above** (USD, empty: no amount rule; 30 by default) and **Made-to-order pieces always pay it** (off by default). By default: 50% on orders above $30. |
| Filaments as bought (PLA Red, PETG Black…)                   | Catalog → Filament stock → **New filament**                      | Its colour (RGB) and its own price; spools come in later.                                                                                                                                                               |
| Materials (PLA, PETG…)                                       | Catalog → Configuration → **Materials**                          | Density and print speed; a reel's own price wins over the material's.                                                                                                                                                   |
| Colours customers may choose                                 | Catalog → Configuration → **Options**                            | Each colour: its swatch, its add-on price, and **Printed from filament** (the reel orders take it from).                                                                                                                |
| Transfer and WhatsApp numbers                                | Settings → **Payment, requests & emails**                        | Shown to customers at checkout.                                                                                                                                                                                         |

## 2. Filament

**A supplier's bill** (several reels, maybe a discount): Catalog → Filament stock → **Vendor
bill**. One line per reel as it is sold ("Elegoo PLA Matte (White)"), its colour, how many
spools, the price of one. Type the bill's discount and where you paid from (cash box or
transfer). Every reel goes on the shelf at what it really cost (the discount shared by price),
and the bill is booked once in the accounts.

**One reel, or a free one:** Filament stock → **Spools received**. For a gift, enter what it is
worth as the price and choose **Not booked**: it counts in costs, not in your spending.

**A material you never had:** in either form, Material → **A new material…**.

**Counting the shelf:** Filament stock → **Weigh the spools**: type what the scale says; the
difference is recorded with your note.

**The whole shelf at once:** Filament stock → **Weigh every filament**. Type what an empty
spool weighs once, then for each filament the sealed spools and what the open one weighs: the
page shows what is on the shelf and the difference as you type. **Save the sweep** records
every difference as a correction (filaments you skip, or that match, record nothing).

**What took a filament:** open a filament: each movement says what it was for, and each part
opens its record (the product, the order, the print run, the piece on Where it is, the
booking). Click its date for the movement's own page.

**Taken from the wrong filament** (the bin printed in PETG but recorded on PLA): open that
movement → **Printed from another filament?** → choose the one it really was → **Move to that
filament**. Its grams go back on the first filament and come off the right one; what it was
for stays, and the page says where it was first. A count can't move (weigh again instead);
an order printed from reels picked per colour changes on its Filaments panel.

**A reel you no longer sell:** open it and untick **Track this filament**.

## 3. A product for the shop

A product's form is a notebook, as in Odoo: tabs for **General** (the 3D model, name,
description, category, shop or hidden), **Printing** (print files, material, grams, time,
colours, its prints), **Price**, **Sizes & options**, **Text & logos**, **Light** and **Photos**, each
saying what it holds ("12.5 g", "3"). The address keeps the tab, so a reload or a link opens
it, and a save refused for a field on another tab opens that tab at the field. Inside a tab,
a part it doesn't use folds to one line (click its title to open it). **Save product** stays
at the bottom of the screen on every tab and saves all of them.

1. Catalog → **Products** → New product. The **Steps** at the top tick off as you go (model,
   name, grams and time, a reel for each colour, shop or hidden); each opens its tab. The
   colours it starts in show under the model (**Shown in**), and in the products list.
2. **3D model:** upload what customers see. An assembled piece: the assembly file. Any model
   fills a new product in by itself as soon as it is read: a sliced `.gcode.3mf` with the
   slicer's own grams, time, size, colours, the material it prints in and each colour's
   **Printed from** set to the closest reel on your shelf (check them); an unsliced 3MF, an
   STL or a GLB with grams and time estimated from its volume (**Use these numbers** fills them
   in again after you change how solid it prints). **Photos** (up to 8, PNG, JPEG or WebP) show
   on its shop page in a strip under the 3D model: a click shows one large, and the model comes
   back when the customer picks an option. Without a model, the first photo is the large view.
3. **Print files:** add each sliced file (Bambu Studio: slice, then File → Export → **Export
   plate sliced file**, a `.gcode.3mf`). The panel shows each file's grams per colour, time
   and set-up. A product with no grams yet takes their totals by itself; **Use the totals** does it
   again: grams, time and colours fill in, purge, prime tower and supports counted.
4. **Colours:** for each colour, **Printed from** your reel (cost and stock follow it). Tick
   **Customers choose this colour** (or every colour) to let them recolour that part; the
   colour group under it is what they choose from (pick the one whose colours are linked to
   your reels, e.g. Showcase colours). **Starts as** under each part is the colour the shop
   shows first, in 3D and in the "from" price; left on automatic it is the choice printed from
   the same reel, else the closest colour.
5. **Price:** every line of the cost with its amount (filament, printer time with its wear and
   electricity, purge waste, failed prints, labour, packaging): untick a line the product
   doesn't take (packaging for a piece sold without a box) and it counts 0. **Add a cost** for
   parts besides the print (a key ring, a lamp's cable): it counts in what one piece costs you,
   so your profit applies to it too. **Count a profit** with the shop's rule or its own (% of
   the cost or USD a piece), or untick it to sell at cost. **Use my own price** to set yours:
   options still add to it, and the panel says what you earn (or lose) at it. **Sells at** is
   what the shop charges, at your price step. The same controls price a custom request.
6. Leave **Visible in the shop** off until it is ready; a product not in the shop can still be
   sold on a quotation. Tick **Studio only (never sold)** for private pieces and tests (the car
   logos): they are printed and costed, but never shown, quoted or ordered.
7. **A name or a logo on it** (any product with a model): the **Text and logos**
   section. Choose **Colours they print in** (a colour option with swatches), then **Add text**
   or **Add a logo**. Put each one on a side (**Front**, **Back**, **Left**, **Right**, **Top**)
   or press **Place it on the model**, then press on the model and drag it where you want it
   (it settles where you let go). **Move** arrows shift it 1 mm (0.2 mm with **Fine**),
   **Centre** puts it in the middle of its face (across, up and down, or both), **Turn**
   turns it 15° or 90°. A place set on the model remembers the flat face under it: a longer
   name is made smaller (and slides to where it fits best) so nothing hangs off the edge,
   and what stands in front of it (a trophy's sculpture before its board). Then:
   **From the edge (mm)** keeps it that far inside (e.g. 6 inside a trophy board's gold line);
   **Gap (mm)** keeps it that far from the parts in front and from the text and logos above
   it in the list (a name under a title); **Centred across where it sits** puts it in the
   middle of the free space on its row. New places start centred with a 3 mm gap; after
   changing a model, place them again so they see its new parts.
   **On the surface**: _Raised_ stands out by the height you give; _Flush_ is set into the
   print, level with it, in its own colour (an inlay: the slicer prints that part in its
   filament). A logo place can offer customers a choice: tick the logos under **Customers
   pick from these logos** (signs on plates: cedar, mother and child, professions…).
   Set its height, widest size, how far it stands out and its colour. Tick **Customers may
   change it** to let them type their own name, pick a font and a colour, turn the logo off
   or put **their own logo** there; a logo place with **Logo: None** stays empty until the
   customer adds theirs. Without the tick it always prints as you set it. The 3D view shows it as it prints,
   and the price counts its filament. On an order, **Download ready to print (3MF)** gives
   the product's print project (its plates, filaments and settings) with the customer's text
   and logos already on the part they belong to, in the filament closest to their colour:
   open it in Bambu Studio, **Slice all**, print. For a piece shown assembled and printed in
   several parts (the trophies), the shop model must carry its print frames
   (`make_trophy_3mf.py` writes them); without them, or for a model that isn't a slicer
   project, the download is the model with the text in place, a part per colour, as before.
   A piece printed from several files (the light box and its name plate) gives that download
   for the one file its text goes on, and the others under it to print as they are.

8. **A light box** (a piece with a light inside, the **Light** tab): press **It lights up**.
   **What glows with the light on**: add the model's parts by name (the list offers the
   names in its file) and how each glows: _White_, _Gold silk_, _Magenta_, _Black_ (dark) or
   _Black, face layer only_ (glows grey, as the Forgea logo's bar does). On the shop page a
   **Light** button under the 3D view darkens the room and lights these up; **Take the panel
   out** shows it lifted out. To let customers make the panel from their own picture or logo,
   tick **Customers may make the panel from their own picture or logo**, press **Place it on
   the model** and click the panel's face (it centres itself on it), check its shape and
   sizes (the 150 × 200 mm oval box's are filled in), tick the ways you offer (_Blended
   colours_, _White only_, _Logo in flat colours_), choose the white's reel (the others are
   used only when a customer's colour looks like them),
   tick the model's parts their panel stands in for (the shop's own panel and logo) and, if
   the product is printed in parts, the print it replaces. The grams an hour (about 9 for
   photos, 24 for logos on the X2D) only set the panel's estimated print time.
   Customers drop a picture: their browser makes the panel (the picture itself is never sent)
   and suggests the best way; they move and zoom it inside the oval, switch the light on to
   see it lit, and the price adds what their panel takes. Its colours start as those of their
   own logo or picture, and they may change each one (white and up to three colours). They
   read plain colours ("Blue"), never your reels.
   On the order, **Filaments** lists each colour they chose: one that looks like a reel of the
   product already has it; for any other pick the reel (the nearest one is offered first), or
   receive a new spool first. The order goes into production only once each has its reel.
   Then **Download their panel (3MF)**: that exact panel, one body per filament, face down,
   with its X2D and filament settings. Open it in Bambu Studio, **Slice**, print it with the
   product's other plates. A colour you never printed lit is an estimate: print a small piece first.
   The name on its base is two **Text and logos** places (step 7) customers type into: the order's
   **Download ready to print (3MF)** is the name plate with their words on it, printed instead of the
   blank name plate listed under it.

**Logos** (Catalog → Configuration → **Logos**): add a logo as an SVG file (export it from
Illustrator, Inkscape, Canva or Figma). Everything drawn prints solid; shapes inside shapes are
holes. Switch one off to stop offering it (orders keep it).

**Name keychains**: in **Personalised text**, a keychain can offer **shapes** (a rounded tag, an
oval, a heart) and **logos** beside the name; customers pick them on the product page. Tick
**Customers may bring their own logo** and they drop a PNG, JPEG or SVG: their browser traces
a picture into an outline (a plain background works best), shown raised in 3D beside their
name, or alone when they leave the name empty. Only the outline is kept, never their file;
orders show it as "Your logo" and print from it like any other.

**Pieces designed freely** (a standing baby initial like Ayla's, a trophy): in **Personalised
text** choose **What it is: Standing initial, designed freely** or **Trophy, designed freely**.
The size is the letter's (or plaque's) height; **Backing** is its thickness (20 mm stands well).
Tick the **logos customers may place on it** (professions, signs) and, if you like, **Customers
may bring their own logo**. On the product page the piece opens dressed in a ready-made look
(baby girl, baby boy, little prince(ss); best teacher, champion, thank-you), in your closest
filaments; customers change the letter and its font, then drag each thing on it where they
want (names, dates, weights, decorations, logos), size, turn, colour, duplicate or remove it,
and switch to **See it in 3D**. Anything placed off the letter is joined to it by the backing,
so the piece always prints as one. Orders list what is on it; the 3MF prints lying flat, the
raised things on top in their colours.

**Design yours** (the shop's menu, `/design`) lists the pieces customers make from their own
logo (keychains with the tick above), then every piece they make theirs: personalised text
pieces and products with a name or logo place they may change.

## 4. Selling

**Shop orders** arrive in Orders → **Orders**. Open one: the figures at the top show its
filament, print time, cost to make and profit; the buttons under "Next step" move it on
(Confirm → Start production → Ready → Delivered). **Start production** takes each colour's
grams from its reel. An order made from a 3MF (a request, a quotation line) shows
**Filaments**: pick the reel each colour of its file prints from (one of yours, of the filament
the file was sliced for: PLA for a PLA file) and **Save the reels**; it can't go into production
before every colour has one, and the site never adds a filament by itself. Changed after
production started, the order's take moves to the new reels (the old one gets its grams back).
Its print run prints from all those reels: when it is **Done** (or fails), what it used beyond the
estimate comes off each reel as the file shares the colours, and the order's figures show the
grams by reel (White 9 g, Magenta 2 g), not all on one.
The order page has a download for every sliced file. Before production,
"What it takes to make" checks each filament against the shelf: **⚠** marks a colour with no
reel (buy it, or link the shop colour to a reel you have) or with too little left.

**A sale you make yourself** (a walk-in, WhatsApp, a client's piece): Orders → **New order**
(or the Dashboard's **New order** button). Fill in who it is for and the lines, press **Create the
order**: it opens as the order. To send a price first instead: Sales → **Quotations** →
New. Pick the product (hidden ones say "not in the shop") or write a free line; **Unit price**
is yours to change, higher or lower than the shop's: profit follows what you charge. Then
**Send** it (the customer accepts online) or **Confirm: create the order** yourself. The
customer's quotation shows each piece in 3D: the file you uploaded for the line, else the
product's model (also for products not in the shop); never the file itself.

**Getting paid:** the order's **Invoices** panel: post the invoice, then **Record the payment**
(cash or transfer). The Business page and the books follow.

**What customers see on the request form:** their model's size as the file says (they check it
is the size they meant), and **Colours we have**: every reel on your shelf with filament left, by
material, one click to fill the colour. Nothing about how much is left or what it cost. A reel
you receive shows there at once and one you use up leaves it, so keeping the shelf right keeps
the form right.

**Custom requests** (customers send a file or an idea): Orders → **Custom requests**. A file is
priced as the shop prices a product (the same costs, profit and reels: each of its colours at
the reel of that colour), and customers see a range around that price (your spread, Payment,
requests & emails). A sliced file uses the slicer's own grams and time and, if you allow it, is
quoted at once at the price itself; customers never see your costs. Otherwise you quote it with
a **quotation**, the one way to quote a request: in its **Quotations** panel, **Write a
quotation** opens the quotation builder filled in with the customer, the pieces and a line for
our design (else their 3D file, else what they asked for) as the product, at the price kept on the
request (else the shop's), and **Quotation
from a product** opens it with a product to choose instead. Check it, **Create the quotation**,
then **Send to the customer**: the request is quoted, and the customer accepts on the
quotation. When their file isn't printable as it is (another printer's project, wrong colours),
fix it, slice it in Bambu Studio for the X2D and add the sliced `.gcode.3mf` as **Our design**
first (a 3MF or STL design prices like a product: sliced exactly, otherwise from its volume): the
customer sees it with the quote, **What it takes** shows its grams and time, and the order prints
from it. **Price by the shop's rules** (pricing.manage) prices it as a product is, worked out again
as you change it: untick what this request doesn't take, **Add a cost** for anything extra (key
rings, paint, delivery: before profit), its own profit (% of the cost, or USD a piece) or **Use my
own price**, then **Keep this price for the quotation**. If the file can't price the line,
**Write a quotation** says why above the form. The request remembers it (cost, profit, costs added, who and when), and **Write a
quotation** starts its line at that price, in any material. On the quotation, **Cost and profit**
(only with pricing rights) shows what those pieces cost and the profit left at the prices typed,
so a price changed by hand shows its real profit. A new design file clears the kept price: work it
out again. The same file gives the same price wherever it is priced
(the product calculator, **Price by the shop's rules**, or a quotation line made from the 3MF):
each colour at the spool that prints it, PLA colours from PLA spools and PETG from PETG, whatever
material the request asked for. A product made from the file links its colours to those spools.

**The client sends their own filament** (their colours, your gold): in **Price by the shop's
rules**, tick those colours under **Filament the client sends us (not charged)**; on a quotation
line made from a 3MF, tick **they send it** beside each. Those colours cost nothing (the printer
time is still charged), and **Keep this price for the quotation** keeps the ticks, so **Write a
quotation** starts with them. The quotation the customer gets (page and email) lists **Filament
to send us**: for each colour, what the pieces use and how much to send, with extra for a
restart (Settings → **Payment, requests & emails** → Custom requests: 25 % and at least 10 g by
default, rounded up to 5 g). On the order those colours need no reel on the **Filaments** panel
and nothing comes off your shelf for them; a print run's Done grams count only your share. When
every colour is theirs, the print run has no reel at all (it says **the client's own filament**):
choose only its printer, then start and finish it as usual.

Customers can say it themselves: when their 3MF has colours, the request form asks **Sending us
your own filament?** with a tick per colour. Their price range leaves those colours out, a sliced
file is then not quoted at once (you check what they send first), and their request page says how
much to send. On your request page **What it takes** names what they send, and the price starts
with those colours ticked (on your own design too, for colours with the same name), as does
**Write a quotation**: untick one to charge it.

An order placed before you knew (Youssof's, say): on its page, **Filaments** panel, tick **The
client sends this filament** under each of their colours and **Save the reels**. That works until
the order is closed, in production too: what stock gave for those colours goes back to the shelf,
the order's cost and profit drop to your share, and its print run keeps only your reels. Untick it
to take it from your shelf again.

**Variants** (a piece in two versions, e.g. "Colours" and "All silver", or a cane in 1.00 m and
1.30 m): in the product's **Sizes and variants**, type the name under **New variant** and press
**Add the variant**, choose its **Material** and add **Its own sliced file** (.gcode.3mf). The file
is read at once: its grams, time and colours become the variant's, and when you save, each colour
is linked to the spool that prints it, so each variant has its own price in the shop (customers
pick a **Version**), in quotations and in orders (an order of it prints from its file). Mark a
piece made only for clients as **Made to order**: the quotation builder lists those first, under
**Custom orders**. A product's page shows how often it was quoted (sent, accepted, declined), per
variant, with its latest quotations and how each looks to the customer.

**One piece in several styles** (a figure's hijab or hair): make each style its own product, then on
each one's form give the same **Family** name (e.g. "Figure"), a group ("Woman", "Boy") and what the
style is called ("Classic"). The shop shows each group once ("Boy figure", from its lowest price, as
its oldest style); customers choose the style on its page, and the colours they picked come along
where the other style has the same part and colour. The cart and the order name the style. Your
product list still shows every style.

**Colours one print takes** (on **Colours**): the most colours a customer may use at once (5 on the
X2D: four reels in the AMS and the outside spool). At the limit, the shop greys out new colours and
says to give two parts the same one; an order over it is refused.

**Colours a part may have** (on **Colours**, _Colours customers may pick for it_): tick a few for a
part and customers choose only from those (skin, lips, eyes, hair, eyebrows); leave all unticked and
every colour on the shelf is offered (clothes, the stand). Got a new skin-tone reel? Add it in Stock,
then tick it here on each figure. When every ticked colour runs out, the part keeps its starting one.

**Made like someone, from a photo**: tick **Can be made like someone, from a photo** on a figure and
its page shows **Start with a photo**. The customer picks the style and colours live, then sends the
photo with a custom request that arrives with both written in it. You sculpt the face in Figurine
Maker, attach the 3D preview and quote it; nothing is printed before the customer accepts. The photo
is made smaller on their phone first, and where it was taken is removed.

**Finishes**: under **Sizes and variants**, a variant's **Its parts' colours** is either as the
customer picks them, or all in one colour (a white one to paint). In one colour there are no parts
to choose, and stock takes all of its grams from that colour's reel.

**An order in the customer's colours**: the order's 3MF comes with those colours already set (parts
of one colour share a reel, and purging follows the new colours). Check that each filament matches
the reel you loaded, slice and print. A variant with its own sliced file prints from that file.

**The figures** come from Figurine Maker on the studio's computer, one catalogue file each: import
them under **Import & export**. Their pages start with ready-made looks: an **Expression** (happy, sad,
surprised) or a whole **Look** (graduate, doctor) picks several options at once, **Surprise me** makes one up,
and **Share this design** gives a link that opens the piece exactly as it was designed. The looks come
with the file and stay as long as the product keeps that 3D model. **Head pose** and **Face shape** turn
and shape the same model: the order's 3MF has the head already turned. **A name on the stand** and **A logo
on the stand** are the customer's to type, add, drag, size and move to the back; they print in one of the
figure's own colours, and the price counts the filament changes they take. Look at a customer's logo before
printing it: other companies' logos need their permission.

**Customers' drawings**: on every product where customers can write a name or add a logo, and on the
figures, **Design it full screen** also lets them draw on the model and add stickers (hearts, stars…). It needs
nothing from you. On a piece with inlaid writing (the trophies, the light box's stand) they draw on the
faces with the writing only, inlaid like it (raised where the writing is raised); such a product needs its
writing placed by clicking the model, or it has no drawing. Elsewhere the drawing is raised 0.6 mm. It prints in the piece's own colours, and shows on the
cart and the order as "Your drawing"; the order's 3MF has it in place. Thin lines crossing many layers
change filament often, so the price follows what is drawn. Look at a drawing before printing it, as at a logo.

**Custom requests by outcome**: Orders → Custom requests filters **New**, **Quote sent**,
**Accepted**, **Declined** and **Cancelled**; a request's Quotations panel counts its quotations
(sent, accepted, declined) and opens each **As the customer sees it**. Customers sort theirs the
same way on **My requests** (Waiting for a quote, Quote ready, Accepted, Declined, Closed).

**Showing custom work** (a client's picture, our model, the print): open the client's order and
press **Show this work** (Custom work page). Its page opens filled in: their picture (from their
request or first message), the model of what was made (our design, the product's, or the line's 3D
file; the other ones are one click away) and the client as a hidden note. Add **photos of the
print**, write the story, save, then publish. Each order has one page; the order links to it.
Work without an order: Catalog → **Showcase** → New showcase page. Either way: write the title and a short story, add **what the client gave** and **photos of
the print**, and choose the model: a product's, or a file of its own. Pages show lowest **place**
first. Nothing is public until you tick **Published** (it needs what the client gave, and the
model or a photo). Then the custom order page links to it ("See what clients gave us and what we
made").

- **The client's name** is the studio's note; visitors see "Made for …" only once you tick **The
  client agreed to be named**. Ask before showing their picture, keep their name out of the story,
  and check the picture itself shows no name, face or phone number.
- Pictures are drawn again before they are sent, so where and when a phone took them never goes
  online.
- A **studio-only** product (e.g. the Smart Cane Stick) is listed as "(studio only)": it gives its
  model and nothing else. It stays out of the shop and off quotations, and visitors turn the model
  in 3D without getting its file.
- Untick **Published**, or delete the page, to take it down: the page goes at once; a copy of a
  picture kept by a browser or Cloudflare may last up to a day.
- Setting it up needs the permission "Show custom work to visitors", which only admins have until
  you give it to someone.

**A free piece for a limited time** (a giveaway, e.g. a free mini keychain this week): Sales →
**Free offers** → New offer. Pick the piece, write what the banner says (and a line under it),
when it starts and ends (studio time) and, if you like, how many to give. While it runs every
shop page shows a banner counting down ("Claim yours"), and the piece's page a **Claim it free**
box: customers design it as usual (name, number, sign, colours), then claim it; it goes in the
cart at $0, one piece. Ordering needs an account, and each customer gets one: the order checks
again that it still runs, isn't used up and isn't theirs already. The offer's page shows how
many were claimed; untick **Running** to stop it at once (orders placed keep theirs). Delivery,
if they choose it, is paid as usual.

## 5. Printing for the studio (tests, gifts, display pieces)

- **A product:** Filament stock → **Printed for the studio**. Grams and cost come from it; a
  piece whose parts customers recolour gets a colour per part (each from its own reel). Each
  colour must print from a filament on your shelf: one with no reel is refused (link it with
  **Printed from** on the product, or add the filament), never added by the site. Tick
  **Keep them on the shelf to sell** and they land in **Ready pieces** at what they cost.
  Tick **A test print** for a print made to try something (a fit, a colour, a setting): it goes
  to **Tests** on Where it is, apart from what you sell, and never on the shelf. A test still
  on the printer goes there when you mark it done.
  A product with no colours of its own (a fit test, a one-colour piece) asks **Printed from**:
  choose the filament it really came off (the gold PETG for a PLA product's test) and its grams
  come off that reel at that reel's price; leave **Its material** to take them from the
  material's plain line.
  The same from Ready pieces → **Printed to sell**: the product shows with its model and the
  colours it starts in; choose each part's colour and the filament comes off those reels.
  Pieces made before (or elsewhere): Ready pieces → **Add pieces by hand** (no filament taken),
  where a product's cost fills in from its grams and time.
- **Anything else:** a quotation at $0 to `hello@forgea-lab.com` with one free line per piece,
  **Confirm**, **Start production**. Each line gets a print run: open it (Orders →
  **Production**), choose the printer and the reel, then **Printing** and **Done** with the
  grams and hours the slicer gave. A piece in several filaments: **Plan another print for this
  order** for each other reel (its hours 0, so time counts once), all of them **before the last
  is Done**. The order's figures show what it took and what it cost.
- **The order follows its prints:** Confirmed, it goes **In production** when its first run is
  _Printing_; it is **Ready** (and the customer told) when the last run is Done with every piece
  right. A run still waiting, or failed and not printed again, keeps it in production: its page
  and its card say "2 of 3 runs printed", or _All printed: mark it ready_. **Back to production**
  on a ready order prints something again (no filament is taken twice, no email). Switch it off
  in Settings → _Orders and delivery_.
- **A print that failed:** Filament stock → **Failed print** (a product), or **Failed** on its
  print run: the filament is counted as lost.
- **Printed on:** both forms take the day it really came off the printer (today by default).
- **Still printing:** tick it and nothing comes off the shelf yet; the print waits on **Where
  it is** as _Printing_. When it comes off, open it there: **It is done** takes its filament,
  **Failed** (how far it got) counts it as lost.

**Where it is** (Orders → Where it is) shows everything printed, as cards in columns:
Printing, In the lab, In the shop, With someone, Given, Sold, Tests, Failed. Studio prints, failed
prints and every order line whose print run is done arrive by themselves (a paid order's
pieces as _Sold_ to its customer). Drag a card to move it; a piece printed whole that came out
wrong goes to _Failed_, one that was only a try to _Tests_ (filter **Tests** to see them all); _With someone_, _Given_ and _Sold_
open its page to say who, by name and, when they have one, their account (a customer, or the
photographer or designer of the team): then the piece shows on their page too. The page also
corrects its name, how many, the note (e.g. "1 black and white, 1 white and light brown") and
the day it was printed. Filter by stage or by the days printed (this month, last month, any two
days); the line above says how many pieces, grams and cost that is. Every move is kept with who
made it, and an order's page shows where its pieces are.

## 6. Checking

- **Money and shares** (on the order and on its invoice): _Receive money_ takes whatever they
  gave: their invoice is paid first, anything above is charged on top (a far delivery, a tip).
  Tap _Cash_ or _Money transfer_ (it starts at how they said they would pay); _Email the invoice
  to …_ is ticked when they have an address: once saved, they get their invoice with this payment
  on it and what is still to pay (or "paid in full"), sent only once even if the form is sent
  twice. Then _Money recorded_ offers _Print receipt_ (one per payment: two when something was
  charged on top) and _Print invoice_, each in a new tab; _Done_ closes it. The same papers stay
  in the order's _Print_ panel.
  _Add a cost_ (screws, fuel: paid from the cash box, or parts off the shelf; tick _Show it on the
  invoice_ to name it there). _Give a share_ to whoever brought the customer, made it or delivered
  it: an amount or a percentage, paid now or owed. The sum says what is left for Forgea, and the
  profit after making it.
- **Give a discount** (on the order's _Money and shares_, once its invoice is posted): take an
  amount off, or forgive all that is left. It is a credit note in the books, shown on the invoice;
  if the invoice itself is credited later, only what they really paid is owed back.
- **Expenses** (Accounting): what you pay to run the studio: Claude, Google Workspace, Hostinger,
  the domain. Give each its price, how often (week, month, 3 months, year, once), its next day and
  where it is paid from. The page says what they come to a month and a year and what is due;
  _Book it as paid_ books it (with the price they really charged) and moves its next day on. _Undo_
  puts a payment back. Switch off what you cancelled.
- **Employees** (Accounting): everyone who gets shares, what each earned, was paid and is owed;
  tick what you pay. No attendance.
- **Parts** (Catalog): what you buy and don't print. A product lists the parts (and other products)
  it is made of; they count in its price, come off the shelf with each order and show on the
  invoice. A product that isn't printed at all: untick _Printed here_.
- **On the shelf** is one list: a piece moved to _On the shelf_ on Where it is counts in Ready
  pieces, and one sold there moves on the board. _Being made_ above the board shows each order's
  piece whole, every print it takes and the time left.
- **Production line** (Orders): everything being made, whole: the assembled piece, each of its
  prints from To print to Done, and the time left. A product lists its prints (_Prints it is made
  in_: _Read them from the files_, or typed); an order gets a run for each. For the studio, _Start
  one_, then move each print along: its filament comes off the shelf when it is Done (tick _Its
  filament is recorded already_ for one you recorded before), and the last one makes it whole.
- **Business** (Accounting): revenue, estimated production cost and profit for any period. Sales
  count on their invoice's date, paid or not: _What the revenue is made of_ lists each one, for
  whom, and what is still owed.
- **Filament stock**: what is left per reel, what to buy and when.
- **Production results**: what was made, lost and left on the shelf.
- **Audit log** (Settings): who changed what.

## 7. Removing things

Each record's page has **Delete…** at the bottom (products, categories, materials, options and
their choices, filaments, printers, leads, lost reasons, stages), and their lists let you tick
several rows and press **Delete…**. Before anything goes, a window shows each record: what goes
with it (a product's sizes, colours and cart lines; a lead's notes), what stops pointing at it
(a colour "printed from" a deleted reel), and what keeps it (an order, a stock movement, a print
run…) with what to do instead, usually switching it off. **Keep them** leaves everything as it
is; **Delete** removes only the ones nothing keeps.

**Two accounts for one customer** (a second walk-in address): open the one to remove
(Customers), and at the bottom **Merge into another customer** (admins): type the email to
keep, tick, Merge. Its orders, quotations, requests, leads, invoices and payments become the
other's with their history, and the duplicate is removed. Studio work for itself goes on the
studio's own customer, hello@forgea-lab.com. Orders, quotations and custom requests are never deleted:
they are **cancelled**, so their history stays.

**A test order that never happened** (admins only): at the bottom of its page, **Remove this
test order** lists what goes with it (its lines, print runs, filament records, pieces, and its
invoices, credit notes and the payments matched to them); type its number and press **Remove**.
The shelf gets its grams back. It refuses an order made from a quotation or a custom request,
or one whose payment also paid something else. Its document numbers are not reused.

## 8. Safety

- A backup is taken every night and before every update (Settings → **Backups**: download
  copies to your PC from time to time).
- Updates reach the site only after every test passes on staging first.

## Printing papers for customers

- **On an order** (the _Print_ panel): _Delivery note_ and _Parcel label_ to go with the parcel
  (the label says what the courier collects, less what was already paid), _Proforma invoice_
  until the order has its invoice, then each invoice and credit note, and a _Receipt_ for every
  payment or refund.
- **What the courier collects** is yours to say on the order (_Delivery money_), or right on
  the delivery note or label: automatic (cash
  on delivery: what is unpaid; transfer: nothing), _already paid_, _not paid yet, but collect
  nothing_, or an amount. Below it, who delivers: you (the fee is yours), or a delivery company
  that hands you the fee or keeps it
  (Settings → _Orders and delivery_ sets what new orders start with). The delivery note and the
  label follow: what to collect, what the company keeps, what it hands you. When the order is
  delivered, exactly that cash is recorded, and a fee they keep is booked as a delivery cost.
- **On an invoice**: _Print_, and its receipts below.
- _Print or save as PDF_ opens the browser's print window; the paper size is set already and can be
  changed for one copy. _Edit this copy_ lets you click any words and type (this copy only).
- **Settings → Printed forms** changes them for good, beside the paper itself: logo (which one,
  how big, where), colours, letters, your details and tax number, and for each form its paper, the
  words above and below, what it shows and every word on it (translate them if you like).

## Quotations, leads and custom requests

- A quotation written from a lead or a custom request shows on both, and each opens the other.
  One written before is linked from either side (_Link it here_) or from the quotation
  (_What it is for_).
- **Send to the customer** works from the lead, the request or the quotation. The lead moves to
  Quoted and the request becomes _Quote ready_; pressing _Quoted_ on a lead with a quotation ready
  asks whether to send it now.
- While a quotation is the request's quote, the customer answers it on the quotation, and its
  price changes there. Accepted, one order is made, the request is accepted and the lead won.
  Declined, the request is declined and the lead waits for your decision. Cancelled, the request
  waits for a quote again.

## Logos customers place themselves

Wherever a piece carries a logo, the customer drags it, sizes it by its corners or the slider, and
it stays inside its place (a trophy's board); on a standing initial the backing grows around it
instead. For a logo place on a product: _Place it on the model_ (so its face is known) and tick
_Customers may change it_.
