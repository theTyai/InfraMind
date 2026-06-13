import { field, id, ts, ep, q, res, st, tr } from "./helpers.js";

/** LearnSphere — course platform with video lessons, quizzes and certificates. */
export default {
  schemaVersion: "3.0",
  project: {
    name: "LearnSphere",
    summary: "An online course platform where instructors publish video courses with quizzes, learners enrol and track progress, and certificates are issued on completion.",
    problem: "Independent instructors need a place to sell structured courses with progress tracking without building video infrastructure.",
    audience: ["Learners taking self-paced courses", "Instructors authoring courses", "Platform admins reviewing content"],
    valueProposition: "Author once, sell anywhere: hosted video, quizzes and verifiable certificates.",
    scale: "100k learners, 1.5k courses, video served via CDN",
    stack: { frontend: "React + Vite", backend: "Node.js + Express", database: "MongoDB", storage: "S3 + CloudFront", video: "Mux" },
    integrations: ["Mux", "Stripe", "Amazon S3"]
  },
  requirements: [
    { id: "REQ-1", kind: "functional", title: "Course authoring", description: "Instructors create courses with sections, lessons and quizzes, and submit for review.", priority: "must" },
    { id: "REQ-2", kind: "functional", title: "Enrolment and purchase", description: "Learners enrol in free courses or pay for paid ones.", priority: "must" },
    { id: "REQ-3", kind: "functional", title: "Progress tracking", description: "Lesson completion and quiz scores are tracked per learner.", priority: "must" },
    { id: "REQ-4", kind: "functional", title: "Certificates", description: "A verifiable certificate is issued when all lessons are complete and quizzes pass.", priority: "should" },
    { id: "REQ-5", kind: "functional", title: "Content review", description: "Admins approve courses before publication.", priority: "should" },
    { id: "REQ-6", kind: "non_functional", title: "Video start under 2 s", description: "Adaptive streaming via CDN.", priority: "should" }
  ],
  actors: [
    { id: "ACT-1", name: "Learner", kind: "human", description: "Enrols and studies.", permissions: ["Read published courses", "Manage own enrolments"] },
    { id: "ACT-2", name: "Instructor", kind: "human", description: "Authors and publishes courses.", permissions: ["Manage own courses", "Read own course analytics"] },
    { id: "ACT-3", name: "Admin", kind: "human", description: "Reviews and moderates content.", permissions: ["Approve or reject courses"] }
  ],
  components: [
    { id: "CMP-web", name: "Learner App", kind: "frontend", technology: "React", description: "Catalogue, player, quizzes and certificates.", requirements: ["REQ-2", "REQ-3"] },
    { id: "CMP-studio", name: "Instructor Studio", kind: "frontend", technology: "React", description: "Course builder and uploads.", requirements: ["REQ-1"] },
    { id: "CMP-api", name: "Course API", kind: "backend", technology: "Node.js + Express", description: "Courses, enrolments, progress, quizzes and certificates.", requirements: ["REQ-1", "REQ-2", "REQ-3", "REQ-4", "REQ-5"] },
    { id: "CMP-auth", name: "Auth", kind: "auth", technology: "JWT cookies + Google OAuth", description: "Accounts and roles." },
    { id: "CMP-db", name: "MongoDB", kind: "database", technology: "MongoDB Atlas", description: "Courses, enrolments, progress, certificates." },
    { id: "CMP-s3", name: "Asset Storage", kind: "storage", technology: "S3 + CloudFront", description: "Thumbnails, attachments and certificate PDFs.", requirements: ["REQ-6"] },
    { id: "CMP-mux", name: "Mux Video", kind: "external", technology: "Mux", description: "Video ingest, encoding and adaptive streaming.", requirements: ["REQ-6"] },
    { id: "CMP-stripe", name: "Stripe", kind: "external", technology: "Stripe Checkout", description: "Course purchases." }
  ],
  connections: [
    { id: "CON-1", from: "CMP-web", to: "CMP-api", kind: "http", label: "REST" },
    { id: "CON-2", from: "CMP-studio", to: "CMP-api", kind: "http", label: "REST" },
    { id: "CON-3", from: "CMP-api", to: "CMP-auth", kind: "auth", label: "Verify session" },
    { id: "CON-4", from: "CMP-api", to: "CMP-db", kind: "database", label: "Mongoose" },
    { id: "CON-5", from: "CMP-auth", to: "CMP-db", kind: "database", label: "users" },
    { id: "CON-6", from: "CMP-api", to: "CMP-mux", kind: "http", label: "Create upload / playback IDs" },
    { id: "CON-7", from: "CMP-mux", to: "CMP-api", kind: "event", label: "asset.ready webhook" },
    { id: "CON-8", from: "CMP-api", to: "CMP-s3", kind: "dataflow", label: "Signed uploads, PDFs" },
    { id: "CON-9", from: "CMP-web", to: "CMP-mux", kind: "dataflow", label: "HLS playback" },
    { id: "CON-10", from: "CMP-api", to: "CMP-stripe", kind: "http", label: "Checkout sessions" }
  ],
  collections: [
    { id: "COL-users", name: "users", component: "CMP-db", description: "Learners, instructors and admins.", fields: [id(), field("email", "String", { required: true, unique: true }), field("name", "String", { required: true }), field("roles", "Array<learner|instructor|admin>", { required: true }), ...ts()] },
    { id: "COL-courses", name: "courses", component: "CMP-db", description: "Course with embedded sections and lesson outlines.", fields: [id(), field("instructorId", "ObjectId", { required: true, index: true, ref: "COL-users" }), field("title", "String", { required: true }), field("slug", "String", { required: true, unique: true }), field("priceCents", "Number", { required: true }), field("status", "draft|in_review|published|rejected", { required: true, index: true }), field("sections", "Array<{title, lessons:[{id, title, muxPlaybackId, durationSec}]}>"), ...ts()] },
    { id: "COL-quizzes", name: "quizzes", component: "CMP-db", description: "Quizzes attached to a course section.", fields: [id(), field("courseId", "ObjectId", { required: true, index: true, ref: "COL-courses" }), field("questions", "Array<{prompt, options, answerIndex}>", { required: true }), field("passScore", "Number", { required: true }), ...ts()] },
    { id: "COL-enrolments", name: "enrolments", component: "CMP-db", description: "Learner enrolment and progress.", fields: [id(), field("userId", "ObjectId", { required: true, ref: "COL-users" }), field("courseId", "ObjectId", { required: true, ref: "COL-courses", index: true }), field("completedLessons", "Array<String>"), field("quizScores", "Map<quizId, Number>"), field("status", "active|completed", { required: true }), ...ts()], indexes: [{ fields: ["userId", "courseId"], unique: true }] },
    { id: "COL-certificates", name: "certificates", component: "CMP-db", description: "Issued certificates with a public verification code.", fields: [id(), field("enrolmentId", "ObjectId", { required: true, unique: true, ref: "COL-enrolments" }), field("code", "String", { required: true, unique: true }), field("pdfKey", "String"), field("issuedAt", "Date", { required: true }), ...ts()] }
  ],
  endpoints: [
    ep("EP-1", "GET", "/api/courses", { summary: "Browse published courses", component: "CMP-api", auth: "public", collections: ["COL-courses"], requirements: ["REQ-2"], query: [q("q"), q("page", "integer")], response: { items: [{ id: "c_1", title: "Intro to SQL", priceCents: 0 }] } }),
    ep("EP-2", "GET", "/api/courses/:slug", { summary: "Course detail with syllabus", component: "CMP-api", auth: "public", collections: ["COL-courses"], requirements: ["REQ-2"], responses: [res(200, "Course", { title: "Intro to SQL", sections: [{ title: "Basics", lessons: 6 }] }), res(404, "Not found")] }),
    ep("EP-3", "POST", "/api/courses/:id/enrol", { summary: "Enrol (free) or start checkout (paid)", component: "CMP-api", idempotent: true, collections: ["COL-enrolments", "COL-courses"], requirements: ["REQ-2"], body: { returnUrl: "https://app.learnsphere.dev/courses/intro-sql" }, responses: [res(201, "Enrolled", { enrolmentId: "e_1" }), res(202, "Checkout required", { checkoutUrl: "https://checkout.stripe.com/..." })] }),
    ep("EP-4", "POST", "/api/enrolments/:id/lessons/:lessonId/complete", { summary: "Mark lesson complete", component: "CMP-api", collections: ["COL-enrolments"], requirements: ["REQ-3"], body: { watchedSec: 600 }, response: { completedLessons: 4, totalLessons: 12 } }),
    ep("EP-5", "POST", "/api/enrolments/:id/quizzes/:quizId/attempts", { summary: "Submit quiz answers", component: "CMP-api", collections: ["COL-enrolments", "COL-quizzes"], requirements: ["REQ-3"], body: { answers: [1, 0, 3] }, response: { score: 80, passed: true } }),
    ep("EP-6", "POST", "/api/enrolments/:id/certificate", { summary: "Issue certificate if eligible", component: "CMP-api", idempotent: true, collections: ["COL-certificates", "COL-enrolments"], requirements: ["REQ-4"], body: {}, responses: [res(201, "Issued", { code: "LS-8F2K-91QA", pdfUrl: "https://cdn.learnsphere.dev/certs/LS-8F2K-91QA.pdf" }), res(422, "Not yet eligible")] }),
    ep("EP-7", "GET", "/api/certificates/:code", { summary: "Public certificate verification", component: "CMP-api", auth: "public", collections: ["COL-certificates"], requirements: ["REQ-4"], response: { valid: true, learner: "Ada L.", course: "Intro to SQL", issuedAt: "2026-02-01" } }),
    ep("EP-8", "POST", "/api/studio/courses", { summary: "Create draft course", component: "CMP-api", collections: ["COL-courses"], requirements: ["REQ-1"], body: { title: "Intro to SQL", priceCents: 0 }, response: { id: "c_9", status: "draft" } }),
    ep("EP-9", "PUT", "/api/studio/courses/:id", { summary: "Save course outline", component: "CMP-api", collections: ["COL-courses"], requirements: ["REQ-1"], body: { sections: [{ title: "Basics", lessons: [] }] }, response: { id: ":id", status: "draft" } }),
    ep("EP-10", "POST", "/api/studio/uploads", { summary: "Get a Mux direct-upload URL", component: "CMP-api", collections: ["COL-courses"], requirements: ["REQ-1"], body: { courseId: "c_9", lessonId: "l_1" }, response: { uploadUrl: "https://storage.mux.com/...", assetId: "a_1" } }),
    ep("EP-11", "POST", "/api/studio/courses/:id/submit", { summary: "Submit for review", component: "CMP-api", collections: ["COL-courses"], requirements: ["REQ-5"], body: {}, response: { id: ":id", status: "in_review" } }),
    ep("EP-12", "POST", "/api/admin/courses/:id/decision", { summary: "Approve or reject", component: "CMP-api", auth: "admin", collections: ["COL-courses"], requirements: ["REQ-5"], body: { decision: "approve", note: "" }, response: { id: ":id", status: "published" } }),
    ep("EP-13", "POST", "/api/webhooks/mux", { summary: "Mux asset events", component: "CMP-api", auth: "public", collections: ["COL-courses"], requirements: ["REQ-1"], body: { type: "video.asset.ready", data: {} }, response: { received: true } })
  ],
  workflows: [
    {
      id: "WF-1", name: "Course publication", actor: "ACT-2", initial: "draft",
      description: "Instructor drafts, submits for review, admin approves or rejects.",
      states: [st("draft", "Draft"), st("in_review", "In review"), st("published", "Published", { terminal: true }), st("rejected", "Rejected")],
      transitions: [
        tr("draft", "in_review", "submit", { guard: "has at least one lesson with ready video", endpoint: "EP-11" }),
        tr("in_review", "published", "approve", { endpoint: "EP-12" }),
        tr("in_review", "rejected", "reject", { endpoint: "EP-12", action: "Notify instructor with note" }),
        tr("rejected", "draft", "revise")
      ],
      scenarios: [{ name: "Approved first time", events: ["submit", "approve"], expect: "published" }, { name: "Rejected then revised", events: ["submit", "reject", "revise"], expect: "draft" }],
      requirements: ["REQ-1", "REQ-5"]
    },
    {
      id: "WF-2", name: "Learner completion", actor: "ACT-1", initial: "enrolled",
      description: "Learner progresses through lessons and quizzes to a certificate.",
      states: [st("enrolled", "Enrolled"), st("learning", "Learning"), st("quiz_failed", "Quiz failed"), st("eligible", "Eligible for certificate"), st("certified", "Certified", { terminal: true })],
      transitions: [
        tr("enrolled", "learning", "start_lesson"),
        tr("learning", "learning", "complete_lesson", { endpoint: "EP-4" }),
        tr("learning", "quiz_failed", "submit_quiz", { guard: "score < passScore", endpoint: "EP-5" }),
        tr("quiz_failed", "learning", "retry"),
        tr("learning", "eligible", "submit_quiz", { guard: "score >= passScore and all lessons complete", endpoint: "EP-5" }),
        tr("eligible", "certified", "issue_certificate", { endpoint: "EP-6" })
      ],
      scenarios: [{ name: "Straight to certificate", events: ["start_lesson", "complete_lesson", "submit_quiz", "issue_certificate"], guards: { "learning|submit_quiz|quiz_failed": false }, expect: "certified" },
        { name: "Fails quiz, retries", events: ["start_lesson", "submit_quiz", "retry"], expect: "learning" }],
      requirements: ["REQ-3", "REQ-4"]
    }
  ],
  tests: [
    { id: "TST-1", name: "Paid course requires checkout before access", kind: "integration", covers: ["EP-3", "REQ-2"], steps: ["Enrol in paid course", "Expect 202 with checkoutUrl", "Lesson access returns 402 until webhook"] },
    { id: "TST-2", name: "Progress is idempotent per lesson", kind: "unit", covers: ["EP-4", "REQ-3"], steps: ["Complete lesson twice", "Expect count incremented once"] },
    { id: "TST-3", name: "Certificate only when eligible", kind: "integration", covers: ["EP-6", "REQ-4"], steps: ["Request certificate with 1 lesson left", "Expect 422"] },
    { id: "TST-4", name: "Course cannot publish without review", kind: "security", covers: ["EP-12", "REQ-5"], steps: ["Instructor calls decision endpoint", "Expect 403"] },
    { id: "TST-5", name: "Author a course end-to-end", kind: "e2e", covers: ["WF-1", "REQ-1"], steps: ["Create", "Upload video", "Submit", "Approve"] }
  ],
  decisions: [
    { id: "ADR-1", title: "Embed sections and lessons in the course document", decision: "Course outlines are embedded; quizzes live in their own collection.", reasoning: "Outlines are always read with the course and stay well under 16MB; quizzes are large and versioned separately.", alternatives: ["Lessons collection"], tradeoffs: ["Editing one lesson rewrites the outline array"] },
    { id: "ADR-2", title: "Mux for video", decision: "Delegate encoding and streaming to Mux.", reasoning: "Adaptive bitrate and global CDN without running transcoders.", alternatives: ["S3 + MediaConvert", "Cloudflare Stream"], tradeoffs: ["Per-minute cost"] }
  ],
  assumptions: [{ id: "ASM-1", text: "Courses are self-paced with no live sessions." }, { id: "ASM-2", text: "Certificates are verified by public code, not blockchain." }],
  risks: [{ id: "RSK-1", title: "Video piracy", impact: "Paid content shared freely.", mitigation: "Signed playback URLs with short expiry." }],
  roadmap: [
    { id: "MS-1", name: "Authoring", goals: ["Studio and video upload"], deliverables: ["Course builder", "Mux integration"] },
    { id: "MS-2", name: "Learning", goals: ["Player, progress and quizzes"], deliverables: ["Learner app", "Quiz engine"] },
    { id: "MS-3", name: "Credentials", goals: ["Certificates and verification"], deliverables: ["PDF certificates", "Public verify page"] }
  ]
};
