import type { IProject, IService } from "../models/index.js";

/**
 * Starter content mirrored from the website (sunvika_realestate_website/src/lib).
 * Prices are stored as numbers (INR) so they can be filtered and sorted.
 * SAMPLE DATA: replace with the real portfolio before going live.
 */
const photo = (id: string, w = 1600) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=80`;
const L = 1e5;
const CR = 1e7;

type SeedProject = Omit<IProject, "createdAt" | "updatedAt" | "createdBy" | "updatedBy">;

export const seedProjects: SeedProject[] = [
  {
    slug: "sunvika-aurum-heights",
    name: "Aurum Heights",
    tagline: "Sky residences above the city",
    category: "Residential",
    status: "Ongoing",
    location: { locality: "VIP Road", city: "Raipur", state: "Chhattisgarh", geo: { type: "Point", coordinates: [81.7036, 21.2361] } },
    price: { min: 68 * L, max: 1.6 * CR, label: "₹ 68 L onwards" },
    configurationLabel: "2, 3 & 4 BHK",
    configurations: [
      { label: "2 BHK", areaMin: 1150, areaMax: 1300, priceFrom: 68 * L },
      { label: "3 BHK", areaMin: 1600, areaMax: 1850, priceFrom: 95 * L },
      { label: "4 BHK", areaMin: 2300, areaMax: 2600, priceFrom: 1.35 * CR },
    ],
    area: { min: 1150, max: 2600, unit: "sq. ft." },
    inventory: { total: 184, available: 71, unitLabel: "apartments" },
    possession: { date: new Date("2027-12-31"), label: "Dec 2027" },
    rera: { number: "PCGRERA000000", status: "Registered" },
    media: {
      cover: photo("photo-1545324418-cc1a3fa10c00"),
      gallery: [photo("photo-1600607687939-ce8a6c25118c"), photo("photo-1600566753190-17f0baa2a6c3"), photo("photo-1600585154340-be6161a56a0c")],
    },
    description:
      "Two 18-storey towers set in 3.2 acres of landscaped greens. Every home is planned for cross-ventilation and natural light, with large sundecks facing the city skyline and a 40,000 sq. ft. clubhouse at its heart.",
    highlights: ["Earthquake-resistant RCC framed structure", "75% open landscaped area", "Double-height entrance lobby", "Vastu-compliant layouts"],
    amenities: ["Infinity pool", "Clubhouse", "Gymnasium", "Kids' play zone", "Jogging track", "24×7 security", "Power backup", "EV charging"],
    isFeatured: true,
    isPublished: true,
    sortOrder: 1,
  },
  {
    slug: "sunvika-palm-villas",
    name: "Palm Villas",
    tagline: "Private villas in a gated township",
    category: "Villas",
    status: "Completed",
    location: { locality: "Kamal Vihar", city: "Raipur", state: "Chhattisgarh", geo: { type: "Point", coordinates: [81.6735, 21.1938] } },
    price: { min: 1.45 * CR, max: 1.9 * CR, label: "₹ 1.45 Cr onwards" },
    configurationLabel: "4 BHK Duplex Villas",
    configurations: [{ label: "4 BHK Duplex", areaMin: 2800, areaMax: 3400, priceFrom: 1.45 * CR }],
    area: { min: 2800, max: 3400, unit: "sq. ft." },
    inventory: { total: 64, available: 4, unitLabel: "villas" },
    possession: { label: "Ready to move" },
    rera: { number: "PCGRERA000001", status: "Registered" },
    media: {
      cover: photo("photo-1613490493576-7fde63acd811"),
      gallery: [photo("photo-1600596542815-ffad4c1539a9"), photo("photo-1512917774080-9991f1c4c750"), photo("photo-1600607687939-ce8a6c25118c")],
    },
    description:
      "A boutique collection of 64 duplex villas, each with a private garden, terrace and two-car parking. Wide tree-lined avenues and an exclusive residents' club make this a calm retreat in the city.",
    highlights: ["Private garden & terrace with every villa", "Italian marble flooring in living areas", "Modular kitchen with chimney & hob", "Smart home automation ready"],
    amenities: ["Residents' club", "Swimming pool", "Landscaped park", "Gated security", "Temple", "Party lawn"],
    isFeatured: true,
    isPublished: true,
    sortOrder: 2,
  },
  {
    slug: "sunvika-trade-square",
    name: "Trade Square",
    tagline: "Grade-A retail & office address",
    category: "Commercial",
    status: "Ongoing",
    location: { locality: "Telibandha", city: "Raipur", state: "Chhattisgarh", geo: { type: "Point", coordinates: [81.6612, 21.2442] } },
    price: { min: 42 * L, max: 6 * CR, label: "₹ 42 L onwards" },
    configurationLabel: "Shops & Office Suites",
    configurations: [
      { label: "Retail shop", areaMin: 250, areaMax: 1200, priceFrom: 42 * L },
      { label: "Office suite", areaMin: 800, areaMax: 4000, priceFrom: 85 * L },
    ],
    area: { min: 250, max: 4000, unit: "sq. ft." },
    inventory: { total: 120, available: 58, unitLabel: "units" },
    possession: { date: new Date("2027-06-30"), label: "Jun 2027" },
    rera: { number: "PCGRERA000002", status: "Registered" },
    media: {
      cover: photo("photo-1486406146926-c627a92ad1ab"),
      gallery: [photo("photo-1497366216548-37526070297c"), photo("photo-1497366811353-6870744d04b2"), photo("photo-1486406146926-c627a92ad1ab")],
    },
    description:
      "A glass-façade commercial landmark on the main road, with high-street retail on the lower floors and flexible office suites above. Designed for visibility, footfall and long-term rental yield.",
    highlights: ["Main-road frontage with high visibility", "Central air-conditioning", "High-speed elevators", "Ample basement parking"],
    amenities: ["Food court", "Conference hall", "Power backup", "CCTV surveillance", "Fire safety systems", "Visitor parking"],
    isFeatured: true,
    isPublished: true,
    sortOrder: 3,
  },
  {
    slug: "sunvika-green-meadows",
    name: "Green Meadows",
    tagline: "Affordable homes, premium living",
    category: "Residential",
    status: "Completed",
    location: { locality: "Amlidih", city: "Raipur", state: "Chhattisgarh", geo: { type: "Point", coordinates: [81.6879, 21.2624] } },
    price: { min: 32 * L, max: 52 * L, label: "₹ 32 L onwards" },
    configurationLabel: "2 & 3 BHK",
    configurations: [
      { label: "2 BHK", areaMin: 980, areaMax: 1100, priceFrom: 32 * L },
      { label: "3 BHK", areaMin: 1300, areaMax: 1450, priceFrom: 44 * L },
    ],
    area: { min: 980, max: 1450, unit: "sq. ft." },
    inventory: { total: 260, available: 12, unitLabel: "apartments" },
    possession: { label: "Ready to move" },
    rera: { number: "PCGRERA000003", status: "Registered" },
    media: {
      cover: photo("photo-1460317442991-0ec209397118"),
      gallery: [photo("photo-1600566753190-17f0baa2a6c3"), photo("photo-1600585154340-be6161a56a0c"), photo("photo-1460317442991-0ec209397118")],
    },
    description:
      "Thoughtfully planned homes for young families, close to schools, hospitals and the city's growth corridor. Delivered on schedule, with over 240 families already living here.",
    highlights: ["Delivered 4 months ahead of schedule", "Bank-approved for home loans", "Rain-water harvesting", "Solar-powered common areas"],
    amenities: ["Community hall", "Gymnasium", "Children's park", "Senior citizen zone", "Covered parking", "24×7 water supply"],
    isFeatured: false,
    isPublished: true,
    sortOrder: 4,
  },
  {
    slug: "sunvika-riverfront-plots",
    name: "Riverfront Enclave",
    tagline: "Approved plots to build your dream",
    category: "Plots",
    status: "Upcoming",
    location: { locality: "Nava Raipur", city: "Raipur", state: "Chhattisgarh", geo: { type: "Point", coordinates: [81.7913, 21.1612] } },
    price: { min: 18 * L, max: 45 * L, label: "₹ 18 L onwards" },
    configurationLabel: "Residential Plots",
    configurations: [{ label: "Residential plot", areaMin: 1200, areaMax: 3000, priceFrom: 18 * L }],
    area: { min: 1200, max: 3000, unit: "sq. ft." },
    inventory: { total: 150, available: 150, unitLabel: "plots" },
    possession: { date: new Date("2027-03-31"), label: "Mar 2027" },
    rera: { status: "Applied" },
    media: {
      cover: photo("photo-1500382017468-9049fed747ef"),
      gallery: [photo("photo-1500382017468-9049fed747ef"), photo("photo-1564013799919-ab600027ffc6"), photo("photo-1600596542815-ffad4c1539a9")],
    },
    description:
      "A gated plotted development in Nava Raipur's planned growth zone, with underground utilities, wide internal roads and a riverside promenade. Optional design-and-build packages are available from our construction team.",
    highlights: ["Clear title, approved layout", "30 & 40 ft. wide internal roads", "Underground drainage & cabling", "Optional turnkey construction"],
    amenities: ["Gated entry", "Riverside walkway", "Street lighting", "Park & open gym", "Water supply", "Security cabin"],
    isFeatured: false,
    isPublished: true,
    sortOrder: 5,
  },
  {
    slug: "sunvika-the-crest",
    name: "The Crest",
    tagline: "Limited-edition penthouses",
    category: "Residential",
    status: "Upcoming",
    location: { locality: "Shankar Nagar", city: "Raipur", state: "Chhattisgarh", geo: { type: "Point", coordinates: [81.6629, 21.2497] } },
    price: { min: 2.2 * CR, max: 3.4 * CR, label: "₹ 2.2 Cr onwards" },
    configurationLabel: "4 & 5 BHK Penthouses",
    configurations: [
      { label: "4 BHK Penthouse", areaMin: 3800, areaMax: 4400, priceFrom: 2.2 * CR },
      { label: "5 BHK Penthouse", areaMin: 4800, areaMax: 5200, priceFrom: 2.9 * CR },
    ],
    area: { min: 3800, max: 5200, unit: "sq. ft." },
    inventory: { total: 24, available: 24, unitLabel: "residences" },
    possession: { date: new Date("2028-12-31"), label: "2028" },
    rera: { status: "Applied" },
    media: {
      cover: photo("photo-1512917774080-9991f1c4c750"),
      gallery: [photo("photo-1600607687939-ce8a6c25118c"), photo("photo-1613490493576-7fde63acd811"), photo("photo-1600566753190-17f0baa2a6c3")],
    },
    description:
      "Only 24 residences, two per floor, each with a private lift lobby and a wrap-around deck. Designed with an award-winning architecture studio for buyers who want the finest address in the city.",
    highlights: ["Private lift lobby for each residence", "Wrap-around sky decks", "Imported fittings & fixtures", "Concierge services"],
    amenities: ["Rooftop pool", "Spa & sauna", "Private theatre", "Business lounge", "Valet parking", "Smart security"],
    isFeatured: false,
    isPublished: true,
    sortOrder: 6,
  },
];

type SeedService = Omit<IService, "createdAt" | "updatedAt">;

export const seedServices: SeedService[] = [
  { slug: "residential-development", title: "Residential Development", category: "construction", icon: "Building2", order: 1, summary: "Apartments and townships planned around light, ventilation and community, built to last decades.", image: photo("photo-1545324418-cc1a3fa10c00", 900), href: "/services", features: [], isActive: true },
  { slug: "villas-custom-homes", title: "Villas & Custom Homes", category: "construction", icon: "Home", order: 2, summary: "Your plot, your vision. We design and build bespoke homes from foundation to finishing.", image: photo("photo-1600596542815-ffad4c1539a9", 900), href: "/services", features: [], isActive: true },
  { slug: "commercial-construction", title: "Commercial Construction", category: "construction", icon: "Landmark", order: 3, summary: "Retail, offices and mixed-use buildings engineered for footfall, efficiency and long-term value.", image: photo("photo-1486406146926-c627a92ad1ab", 900), href: "/services", features: [], isActive: true },
  { slug: "turnkey-contracting", title: "Turnkey Contracting", category: "construction", icon: "HardHat", order: 4, summary: "End-to-end civil construction with fixed budgets, weekly progress reports and quality audits.", image: photo("photo-1541888946425-d81bb19240f5", 900), href: "/services", features: [], isActive: true },
  { slug: "interior-design", title: "Interior Design", category: "design", icon: "Sofa", order: 5, summary: "Modern, functional interiors, from modular kitchens to complete home styling.", image: photo("photo-1600607687939-ce8a6c25118c", 900), href: "/services", features: [], isActive: true },
  { slug: "renovation-remodelling", title: "Renovation & Remodelling", category: "design", icon: "Hammer", order: 6, summary: "Give an old property a new life with structural upgrades, extensions and modern finishes.", image: photo("photo-1503387762-592deb58ef4e", 900), href: "/services", features: [], isActive: true },
  {
    slug: "residential-solar", title: "Residential Solar", category: "solar", icon: "Sun", order: 7,
    summary: "Rooftop solar for homes and societies, with subsidy support and net metering. Cut your bill by up to 90%.",
    image: photo("photo-1624397640148-949b1732bb0a", 900), href: "/solar#residential", isActive: true,
    features: ["On-grid, hybrid (with battery backup) and off-grid systems", "PM Surya Ghar subsidy application handled end to end", "Elevated structures that keep your terrace usable", "Net-metering approval from your electricity board"],
  },
  {
    slug: "commercial-solar", title: "Commercial Solar", category: "solar", icon: "Factory", order: 8,
    summary: "Rooftop and ground-mounted plants for shops, offices, schools and factories, from 25 kW to 1 MW+.",
    image: photo("photo-1613665813446-82a78c468a1d", 900), href: "/solar#commercial", isActive: true,
    features: ["Rooftop, carport and ground-mounted plants up to 1 MW+", "Buy outright (CAPEX) or pay per unit with zero upfront (RESCO)", "Tax benefits such as accelerated depreciation", "Remote performance monitoring and annual maintenance"],
  },
];

/** Placeholder reviews from the website. Seeded UNPUBLISHED: add real client names, then publish. */
export const seedTestimonials = [
  { projectSlug: "sunvika-palm-villas", name: "Client name", role: "Homeowner, Palm Villas", rating: 5, order: 1, quote: "From the first site visit to the day we got our keys, the team was transparent about every detail. Our home was handed over exactly when they promised." },
  { projectSlug: undefined, name: "Client name", role: "Custom home client", rating: 5, order: 2, quote: "We hired Sunvika to build our house on our own plot. The weekly updates and fixed pricing meant zero surprises. The finishing quality is outstanding." },
  { projectSlug: "sunvika-trade-square", name: "Client name", role: "Business owner, Trade Square", rating: 5, order: 3, quote: "Our showroom at Trade Square gets great footfall. The construction quality and the way the building is managed have exceeded our expectations." },
];
