import { Boxes, Table2, User } from "lucide-react";
import { KIND_ICON } from "../common";


/** Small line marks for the technologies people name most. They hint at the technology and are not its logo. */
const MARKS = [
  [/react|next\.?js|preact/i, "React", <><circle cx="12" cy="12" r="1.9" className="t-fill" /><ellipse cx="12" cy="12" rx="10" ry="3.9" /><ellipse cx="12" cy="12" rx="10" ry="3.9" transform="rotate(60 12 12)" /><ellipse cx="12" cy="12" rx="10" ry="3.9" transform="rotate(120 12 12)" /></>],
  [/vue|nuxt/i, "Vue", <><path d="M2.5 4.5 12 20.5l9.5-16" /><path d="M7.5 4.5 12 12l4.5-7.5" /></>],
  [/angular/i, "Angular", <><path d="M12 2.5 21 6l-1.4 11.5L12 21.5l-7.6-4L3 6z" /><path d="m8 16 4-9.5L16 16M9.4 13h5.2" /></>],
  [/svelte/i, "Svelte", <path d="M17.5 5.5a5 5 0 0 0-7-1L6.3 7.3a4.2 4.2 0 0 0 .5 7.2l4.2 2M6.5 18.5a5 5 0 0 0 7 1l4.2-2.8a4.2 4.2 0 0 0-.5-7.2L13 7.5" />],
  [/mongo/i, "MongoDB", <><path d="M12 2c1 3 5 5.5 5 10.5 0 4-2.5 6-4.3 7.2L12 22l-.7-2.3C9.5 18.5 7 16.5 7 12.5 7 7.5 11 5 12 2z" /><path d="M12 7.5V22" /></>],
  [/postgres|mysql|sql|maria/i, "SQL", <Table2 />],
  [/redis|valkey|memcache/i, "Redis", <><path d="m12 3 9 3.8-9 3.8-9-3.8z" /><path d="m3 11.5 9 3.8 9-3.8M3 16.2 12 20l9-3.8" /></>],
  [/kafka/i, "Kafka", <><circle cx="8" cy="12" r="2.6" /><circle cx="8" cy="4.5" r="2" /><circle cx="8" cy="19.5" r="2" /><circle cx="17" cy="8" r="2" /><circle cx="17" cy="16" r="2" /><path d="M8 6.5v2.9M8 14.6v2.9M10.3 10.7l4.9-1.8M10.3 13.3l4.9 1.8" /></>],
  [/rabbit|bull|sqs|agenda|queue|celery/i, "Queue", <><rect x="2.5" y="7" width="5" height="10" rx="1" /><rect x="9.5" y="7" width="5" height="10" rx="1" /><path d="M17 12h5m-2.2-2.4L22 12l-2.2 2.4" /></>],
  [/nest/i, "NestJS", <><path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7z" /><path d="M8.5 16V8.5l7 7.5V8" /></>],
  [/express|fastify|koa|node/i, "Node.js", <><path d="M12 2.5 20.5 7.2v9.6L12 21.5l-8.5-4.7V7.2z" /><path d="M9 9v6l-1.5 1M16 9.5c-3.5-1-3.5 1.8-1.5 2.2s2 3-1.7 2" /></>],
  [/python|django|flask|fastapi/i, "Python", <><path d="M12 3c-4 0-4 1.5-4 3v2.5h5M8 8.5H6c-2 0-3 1.5-3 3.7s1 3.8 3 3.8h2v-2.5c0-1.5 1-2.5 2.5-2.5h3c1.5 0 2.5-1 2.5-2.5V6c0-2-1.5-3-4-3z" /><path d="M16 8.5h2c2 0 3 1.5 3 3.5s-1 4-3 4h-6M16 16v2c0 2-1.5 3-4 3s-4-1-4-3" /></>],
  [/\bgo\b|golang|gin\b/i, "Go", <><circle cx="8" cy="12" r="4.7" /><path d="M8 12h4.5" /><circle cx="18" cy="12" r="3.7" /></>],
  [/spring|java\b|kotlin/i, "Java", <><path d="M5 11h11v4a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 12h1.5a2.5 2.5 0 0 1 0 5H16" /><path d="M8 8c0-2 2-2 2-4M12 8c0-2 2-2 2-4" /></>],
  [/s3|blob|bucket|storage|cloudinary|r2\b/i, "Object storage", <><path d="M4 6l2 14c3 1.3 9 1.3 12 0l2-14" /><ellipse cx="12" cy="6" rx="8" ry="2.8" /></>],
  [/stripe|paypal|payment|adyen|razorpay/i, "Payments", <><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M2.5 9.5h19M6 15h4" /></>],
  [/twilio|sms|sendgrid|mail|ses\b|resend/i, "Messages", <><rect x="2.5" y="5" width="19" height="14" rx="2" /><path d="m3 6.5 9 7 9-7" /></>],
  [/clickhouse|druid|bigquery|snowflake/i, "Column store", <path d="M4 3v18M8.5 3v18M13 3v18M17.5 3v18M21.5 10v4" />],
  [/jwt|oauth|auth0|cookie|session|passport/i, "Sign-in", <><circle cx="8" cy="14" r="4.5" /><path d="m11.3 10.7 8-8M16 6l3 3M13.5 8.5 16 11" /></>],
  [/docker|kubernetes|k8s/i, "Containers", <><path d="M3 12h16.5c1.5 0 2-1 2-1-1 6-4.5 8.5-9.5 8.5S3.5 17 3 12z" /><path d="M5.5 12V9h9v3M8.5 12V6h6v3M11.5 12V6" /></>]
];
const KIND_EXTRA = { collection: Table2, system: Boxes, actor: User };

export const techName = technology => MARKS.find(([re]) => re.test(technology || ""))?.[1] || null;

/** Sized by `size`, drawn in the current text colour. Falls back to the picture of the kind of part. */
export function TechIcon({ technology, kind, size = 16, ...rest }) {
  const found = MARKS.find(([re]) => re.test(technology || ""));
  const Fallback = KIND_EXTRA[kind] || KIND_ICON[kind] || Boxes;
  if (!found) return <Fallback width={size} height={size} strokeWidth={1.7} aria-hidden {...rest} />;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="tech-icon" aria-hidden {...rest}>
      {found[2]}
    </svg>
  );
}
