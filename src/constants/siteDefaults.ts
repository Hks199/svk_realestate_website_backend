import type { ISiteSettings } from "../models/siteSettings.model.js";

export type SiteContent = Omit<ISiteSettings, "key" | "updatedBy" | "createdAt" | "updatedAt">;

/**
 * The website's built-in content (sunvika_realestate_website/src/lib/site.ts and content.ts).
 * Used to seed the database and returned by GET /site until an admin saves the first change.
 */
export const SITE_DEFAULTS: SiteContent = {
  company: {
    name: "Sunvika",
    fullName: "Sunvika Builders & Developers",
    tagline: "Powering Tomorrow, Building Today",
    description:
      "Sunvika Builders & Developers designs and builds premium homes, villas and commercial spaces with honest pricing, on-time delivery and uncompromising quality.",
    founded: 2008,
    logo: "",
  },
  contact: {
    phone: "+91 98765 43210",
    whatsapp: "+91 98765 43210",
    email: "hello@sunvika.in",
    address: "2nd Floor, Sunvika House, VIP Road, Raipur, Chhattisgarh 492001",
    hours: "Mon – Sat, 10:00 AM – 7:00 PM",
    mapEmbed: "https://www.google.com/maps?q=Sunvika+Pvt.+Ltd.&ll=21.2309003,81.6396362&z=17&output=embed",
  },
  socials: {
    facebook: "https://www.facebook.com/sunvikaofficial",
    instagram: "https://www.instagram.com/sunvikaofficial",
    linkedin: "https://www.linkedin.com/in/hr-manager-70abb8441",
    youtube: "#",
    x: "",
  },
  stats: [
    { value: 18, suffix: "+", label: "Years of excellence" },
    { value: 42, suffix: "", label: "Projects delivered" },
    { value: 3500, suffix: "+", label: "Happy families" },
    { value: 2.8, suffix: "M", label: "Sq. ft. constructed", decimals: 1 },
  ],
  heroSlides: [
    {
      key: "construction",
      service: "Construction",
      eyebrow: "Construction & turnkey contracting",
      title: "We build *what lasts* for generations.",
      text: "End-to-end civil construction with fixed budgets, weekly progress reports and quality audits at every stage.",
      href: "/services",
      cta: "Start your build",
      video: "/videos/construction.mp4",
      poster: "/videos/construction.jpg",
      isActive: true,
    },
    {
      key: "residential",
      service: "Residential",
      eyebrow: "Residential buildings & townships",
      title: "Homes designed around *how you live.*",
      text: "Apartments and townships planned around light, ventilation and community, built to last decades.",
      href: "/projects",
      cta: "Explore projects",
      video: "/videos/residential.mp4",
      poster: "/videos/residential.jpg",
      isActive: true,
    },
    {
      key: "villas",
      service: "Villas",
      eyebrow: "Villas & custom homes",
      title: "Your plot. Your vision. *Our craft.*",
      text: "Bespoke villas designed and built from foundation to finishing, with every approval handled for you.",
      href: "/services",
      cta: "Design my villa",
      video: "/videos/villas.mp4",
      poster: "/videos/villas.jpg",
      isActive: true,
    },
    {
      key: "interiors",
      service: "Interiors",
      eyebrow: "Interior design",
      title: "Interiors that feel *just like you.*",
      text: "Modular kitchens, wardrobes, false ceilings, lighting and complete home styling, delivered turnkey.",
      href: "/services",
      cta: "Plan my interiors",
      video: "/videos/interiors.mp4",
      poster: "/videos/interiors.jpg",
      isActive: true,
    },
    {
      key: "commercial",
      service: "Commercial",
      eyebrow: "Commercial construction",
      title: "Spaces engineered for *business.*",
      text: "Offices, showrooms, retail and warehouses built for footfall, efficiency and long-term value.",
      href: "/services",
      cta: "Discuss your project",
      video: "/videos/commercial.mp4",
      poster: "/videos/commercial.jpg",
      isActive: true,
    },
    {
      key: "planning",
      service: "Architecture",
      eyebrow: "Architecture & planning",
      title: "Every great building *starts on paper.*",
      text: "In-house architects and engineers for planning, 3D design, structural design and approvals.",
      href: "/contact",
      cta: "Talk to an architect",
      video: "/videos/planning.mp4",
      poster: "/videos/planning.jpg",
      isActive: true,
    },
  ],
  whyUs: [
    {
      icon: "ShieldCheck",
      title: "RERA registered & transparent",
      text: "Clear titles, approved plans and no hidden charges. Every document is shared upfront.",
    },
    {
      icon: "CalendarCheck",
      title: "On-time possession",
      text: "A track record of delivering on schedule, backed by disciplined project management.",
    },
    {
      icon: "Gem",
      title: "Premium materials",
      text: "Branded cement, steel and fittings, tested in-house at every stage of construction.",
    },
    {
      icon: "Handshake",
      title: "Lifetime relationship",
      text: "Dedicated after-sales support and maintenance long after you get your keys.",
    },
  ],
  process: [
    { title: "Consultation", text: "Understand your needs, budget and timeline." },
    { title: "Design & Planning", text: "Architecture, structural design and approvals." },
    { title: "Construction", text: "Quality-controlled build with live progress updates." },
    { title: "Handover", text: "Inspection, documentation and your keys, on time." },
  ],
  partners: ["UltraTech", "Tata Steel", "Asian Paints", "Jaquar", "Kajaria", "Schneider", "HDFC Bank", "SBI Home Loans"],
  seo: {
    title: "Sunvika Builders & Developers | Homes, Villas & Solar in Raipur",
    description:
      "Premium homes, villas, commercial spaces and rooftop solar in Raipur. RERA-registered projects, honest pricing and on-time delivery.",
    keywords: ["builders in Raipur", "flats in Raipur", "villas in Raipur", "rooftop solar Raipur"],
    ogImage: "",
  },
  brochure: { url: "", label: "Brochure" },
  rateCard: { url: "", label: "Download rate card" },
};
