import { Schema, model, type HydratedDocument, type Types } from "mongoose";

/**
 * Everything on the website that is not a project, service or testimonial:
 * company details, contact info, home-page hero, stats, "why us", process, partners and SEO.
 *
 * Stored as ONE document (key "main"). The website reads it in a single query and
 * caches it; the admin panel edits it section by section.
 */
export interface HeroSlide {
  key: string;
  service: string;
  eyebrow: string;
  /** Wrap the highlighted words in *asterisks*: "We build *what lasts* for generations." */
  title: string;
  text: string;
  href: string;
  cta: string;
  video?: string;
  poster?: string;
  isActive: boolean;
}

export interface ISiteSettings {
  key: "main";
  company: {
    name: string;
    fullName: string;
    tagline: string;
    description: string;
    founded?: number;
    logo?: string;
  };
  contact: {
    phone: string;
    whatsapp: string;
    email: string;
    address: string;
    hours: string;
    mapEmbed?: string;
  };
  socials: { facebook?: string; instagram?: string; linkedin?: string; youtube?: string; x?: string };
  stats: { value: number; suffix?: string; label: string; decimals?: number }[];
  heroSlides: HeroSlide[];
  whyUs: { icon: string; title: string; text: string }[];
  process: { title: string; text: string }[];
  partners: string[];
  seo: { title?: string; description?: string; keywords: string[]; ogImage?: string };
  /** Company brochure (PDF in the media library). Empty url hides the website's download button. */
  brochure: { url?: string; label?: string };
  /** Rate card (PDF in the media library): the estimator page's download button. Empty url hides it. */
  rateCard: { url?: string; label?: string };
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export type SiteSettingsDocument = HydratedDocument<ISiteSettings>;

const str = (max: number, required = false) => ({ type: String, trim: true, maxlength: max, required });
const sub = { _id: false } as const;

const siteSettingsSchema = new Schema<ISiteSettings>(
  {
    key: { type: String, enum: ["main"], default: "main", required: true },
    company: new Schema(
      {
        name: str(60, true),
        fullName: str(120, true),
        tagline: str(160),
        description: str(600),
        founded: { type: Number, min: 1900, max: 2100 },
        logo: str(500),
      },
      sub,
    ),
    contact: new Schema(
      {
        phone: str(30, true),
        whatsapp: str(30),
        email: str(120),
        address: str(300),
        hours: str(120),
        mapEmbed: str(1000),
      },
      sub,
    ),
    socials: new Schema(
      { facebook: str(300), instagram: str(300), linkedin: str(300), youtube: str(300), x: str(300) },
      sub,
    ),
    stats: [
      new Schema(
        { value: { type: Number, required: true }, suffix: str(6), label: str(60, true), decimals: Number },
        sub,
      ),
    ],
    heroSlides: [
      new Schema(
        {
          key: str(40, true),
          service: str(40, true),
          eyebrow: str(80),
          title: str(140, true),
          text: str(300),
          href: str(200),
          cta: str(40),
          video: str(500),
          poster: str(500),
          isActive: { type: Boolean, default: true },
        },
        sub,
      ),
    ],
    whyUs: [new Schema({ icon: str(40), title: str(80, true), text: str(300) }, sub)],
    process: [new Schema({ title: str(60, true), text: str(200) }, sub)],
    partners: [str(60)],
    seo: new Schema(
      { title: str(70), description: str(170), keywords: [str(40)], ogImage: str(500) },
      sub,
    ),
    brochure: new Schema({ url: str(500), label: str(40) }, sub),
    rateCard: new Schema({ url: str(500), label: str(40) }, sub),
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true, toJSON: { versionKey: false } },
);

siteSettingsSchema.index({ key: 1 }, { unique: true });

export const SiteSettings = model<ISiteSettings>("SiteSettings", siteSettingsSchema, "site_settings");
