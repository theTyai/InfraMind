import {
  Activity, Award, BadgeCheck, Bell, BookOpen, Building2, CalendarDays, CalendarX2, ChartColumn, Check, CircleDot, Clock, CreditCard, FileText, Hourglass,
  Image, Layers, Lock, Mail, Package, PackageCheck, PencilLine, Reply, SearchCheck, ShoppingCart, Star, Tag, TriangleAlert, Truck, Undo2, User, Video, X
} from "lucide-react";

// First match wins, so the more specific words come first.
const THINGS = [
  [/reply|answer/, Reply],
  [/session|auth|token|login|password/, Lock],
  [/cart|basket|checkout/, ShoppingCart],
  [/pay|paid|card|charge|refund|invoice|deposit|price|billing/, CreditCard],
  [/ship|deliver|courier/, Truck],
  [/order|parcel|package/, Package],
  [/product|item|catalog|service|categor/, Tag],
  [/book|slot|appoint|calendar|schedul|availab/, CalendarDays],
  [/certificat|award/, Award],
  [/course|lesson|quiz|enrol|progress/, BookOpen],
  [/video|media/, Video],
  [/image|photo|upload/, Image],
  [/mail/, Mail],
  [/alert|notif|remind|sms|rule/, Bell],
  [/dashboard|chart|report|funnel|metric/, ChartColumn],
  [/event|batch|ingest|track/, Activity],
  [/review|rating/, Star],
  [/business|team|workspace|organi|compan/, Building2],
  [/user|customer|client|member|staff|learner|student|seller|people|account/, User],
  [/job|queue/, Layers]
];
const STATES = [
  [/conflict|declin|fail|lost|error|dead/, TriangleAlert],
  [/cancel|reject|delet|expire|skip|mute/, X],
  [/no.?show/, CalendarX2],
  [/refund|return/, Undo2],
  [/pending|wait|queue|hold|held/, Hourglass],
  [/scheduled/, Clock],
  [/review/, SearchCheck],
  [/draft|edit/, PencilLine],
  [/shipped|sending|transit/, Truck],
  [/delivered|fulfil/, PackageCheck],
  [/confirm|approv|eligible/, BadgeCheck]
];
const find = (table, text) => table.find(([re]) => re.test(text.toLowerCase()))?.[1];

/** A picture for a kind of record or message, by its name. */
export const thingIcon = name => find(THINGS, name || "") || FileText;
/** A picture for a step of a flow. */
export const stateIcon = s => find(STATES, s.name) || find(THINGS, s.name) || (s.failure ? X : s.terminal ? Check : CircleDot);
