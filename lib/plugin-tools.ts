import type { SettingValue } from "./extension-settings";

export type Options = Record<string, SettingValue>;
export type Inputs = Record<string, string>;
export type Control = [
  label: string,
  sample: string,
  kind?: "date" | "number" | "multiline" | "color" | "email" | string[],
];
type Result = Record<string, string | number | boolean>;
type Output = { rows: Result; data?: unknown; href?: string; action?: string };
type Tool = {
  title: string;
  fields: Record<string, Control>;
  run: (s: Options, i: Inputs) => Output;
};

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
function count(v: string, max = 10000000) {
  check(
    /^\d{1,9}$/.test(v) && Number(v) <= max,
    "Enter a whole number between 0 and " + max + ".",
  );
  return Number(v);
}
function shift(date: string, days: number, hours = 0) {
  const d = new Date(date + "T00:00:00Z");
  check(
    Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === date,
    "Choose a valid date.",
  );
  d.setUTCHours(hours + days * 24);
  return (
    d
      .toISOString()
      .slice(0, hours ? 16 : 10)
      .replace("T", " ") + (hours ? " UTC" : "")
  );
}
function money(cents: number) {
  return (cents / 100).toFixed(2);
}
function ratio(hex: string) {
  check(/^#[a-f\d]{6}$/i.test(hex), "Choose a color.");
  return (
    [0.2126, 0.7152, 0.0722].reduce((l, w, i) => {
      const c = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
      return l + w * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    }, 0) + 0.05
  );
}
function safeRoute(path: string) {
  check(
    /^\/[a-z0-9][a-z0-9/_-]*$/i.test(path),
    "Use a local path without query strings or fragments.",
  );
  return path;
}
function address(email: string) {
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "Enter a valid email.");
  return email.toLowerCase();
}
function renew(date: string, months: number) {
  const d = new Date(shift(date, 0) + "T00:00Z");
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months + 1, 0);
  d.setUTCDate(Math.min(day, d.getUTCDate()));
  return d.toISOString().slice(0, 10);
}
function imported(input: string, sep: string, limit: number) {
  const delimiter = (
    { tab: "\t", comma: ",", semicolon: ";" } as Record<string, string>
  )[sep];
  check(delimiter, "Choose a separator.");
  const rows: string[][] = [];
  let row: string[] = [],
    field = "",
    quoted = false,
    closed = false;
  for (let i = 0; i <= input.length; i++) {
    const c = input[i] ?? "\n";
    if (quoted) {
      if (c !== '"') field += c;
      else if (input[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (c === delimiter || c === "\n" || c === "\r") {
      row.push(field.trim());
      field = "";
      closed = false;
      if (c !== delimiter) {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else if (c === '"' && !field && !closed) quoted = true;
    else {
      check(!closed && c !== '"', "Check quotation marks in the source.");
      field += c;
    }
  }
  check(
    !quoted && rows.length > 1,
    "Provide a header and at least one complete row.",
  );
  const headers = rows.shift()!;
  check(
    headers.includes("body") &&
      headers.includes("title") &&
      headers.includes("slug") &&
      new Set(headers).size === headers.length &&
      headers.every((h) =>
        ["title", "slug", "type", "body", "excerpt"].includes(h),
      ),
    "Include title, slug and body. Optional columns are type and excerpt.",
  );
  const seen = new Set<string>();
  const entries = rows.map((values, i) => {
    const item = Object.fromEntries(headers.map((h, j) => [h, values[j]]));
    const key = (item.type || "article") + "/" + item.slug;
    check(
      values.length === headers.length &&
        item.title?.length >= 2 &&
        item.title.length <= 180 &&
        item.body &&
        (item.excerpt || "").length <= 600 &&
        /^[a-z0-9][a-z0-9_-]{1,63}$/.test(item.type || "article") &&
        /^(?!.*(--|__))[a-z0-9][a-z0-9_-]{1,63}$/.test(item.slug) &&
        !seen.has(key),
      "Check row " + (i + 2) + " for invalid fields or a duplicate slug.",
    );
    seen.add(key);
    return {
      title: item.title,
      slug: item.slug,
      body: item.body || "",
      excerpt: item.excerpt || "",
      type: item.type || "article",
    };
  });
  const n = Math.max(1, Math.min(100, Math.trunc(limit)));
  return {
    rows: {
      Drafts: entries.length,
      Batches: Math.ceil(entries.length / n),
      "Rows per batch (100 maximum)": n,
      "First title": entries[0].title,
    },
    data: Array.from({ length: Math.ceil(entries.length / n) }, (_, i) => ({
      schema: "kujo.cms.draft-import/v1",
      entries: entries.slice(i * n, i * n + n),
    })),
  };
}
const start: Control = ["Start date", "2027-03-12", "date"];
const total: Control = ["Subtotal in cents", "7500", "number"];
const subject: Control = ["Title", "Open studio weekend"];
const article = "/cms/content";
const examples = "Join us on Saturday for a screen printing workshop.";
const body: Control = ["Text", examples, "multiline"];

export const tools: Record<string, Tool> = {
  editorial_workflow: {
    title: "Assign a review",
    fields: {
      title: subject,
      author: ["Author", "Alex"],
      reviewer: ["Reviewer", "Sam"],
      date: start,
    },
    run: (s, i) => {
      check(
        !s.separate_review ||
          i.author.toLowerCase() !== i.reviewer.toLowerCase(),
        "Choose someone other than the author.",
      );
      return {
        rows: {
          Draft: i.title,
          Reviewer: i.reviewer,
          "Due from midnight UTC": shift(i.date, 0, +s.review_hours),
        },
        href: article,
        action: "Find draft",
      };
    },
  },
  content_importer: {
    title: "Validate and split a CSV",
    fields: {
      source: [
        "CSV with headers",
        "title,slug,body\nOpen studio,open-studio,Saturday at ten\nPrint class,print-class,Bring a bag",
        "multiline",
      ],
    },
    run: (s, i) => imported(i.source, String(s.separator), +s.batch_size),
  },
  social_publisher: {
    title: "Compose a social post",
    fields: { body },
    run: (s, i) => {
      const left =
        (
          { Bluesky: 300, Mastodon: 500, LinkedIn: 3000 } as Record<
            string,
            number
          >
        )[String(s.network)] -
        Array.from(i.body).length -
        Number(s.reserve_chars);
      return {
        rows: {
          Network: s.network,
          "Characters left (estimate)": left,
          Copy: i.body,
          Review: left < 0 ? "Shorten before review" : "Ready for review",
        },
      };
    },
  },
  campaign_manager: {
    title: "Build a campaign link",
    fields: {
      landing: ["Page or article path", "/pages/print-weekend"],
      campaign: ["Campaign identifier", "spring-studio"],
    },
    run: (s, i) => {
      check(
        /^\/(articles?|pages?)\/[a-z0-9][a-z0-9_-]{1,127}$/.test(i.landing) &&
          /^[a-z0-9][a-z0-9_-]{0,39}$/.test(i.campaign),
        "Use a published page or article path and a lowercase campaign identifier.",
      );
      const query = new URLSearchParams({
        utm_source: String(s.source_name),
        utm_medium: String(s.medium),
        utm_campaign: i.campaign,
      });
      return {
        rows: { "Campaign link": i.landing + "?" + query },
        href: i.landing + "?" + query,
        action: "Open landing page",
      };
    },
  },
  commerce: {
    title: "Review a stock reservation",
    fields: {
      sku: ["SKU", "INK-04"],
      stock: ["On hand", "24", "number"],
      held: ["Reserved", "8", "number"],
      quantity: ["Requested", "4", "number"],
    },
    run: (s, i) => {
      const available = Math.max(
          0,
          count(i.stock) - count(i.held) - Number(s.reserve_units),
        ),
        qty = count(i.quantity);
      check(
        qty > 0 && +i.held <= +i.stock,
        "Check the requested quantity and existing holds.",
      );
      return {
        rows: {
          SKU: i.sku,
          Available: available,
          "Can reserve": qty <= available,
          "After reservation":
            qty <= available ? available - qty : "Insufficient stock",
          Reorder: available - Math.min(qty, available) <= Number(s.low_units),
        },
      };
    },
  },
  memberships: {
    title: "Calculate a membership term",
    fields: { member: ["Member reference", "Member 42"], date: start },
    run: (s, i) => ({
      rows: {
        Member: i.member,
        Renewal: shift(i.date, +s.term_days),
        "Grace ends": shift(i.date, +s.term_days + +s.grace_days),
      },
    }),
  },
  digital_downloads: {
    title: "Review a download entitlement",
    fields: {
      order: ["Order reference", "Order 108"],
      date: start,
      used: ["Previous downloads", "1", "number"],
    },
    run: (s, i) => ({
      rows: {
        Order: i.order,
        "Expires from midnight UTC": shift(i.date, 0, +s.access_hours),
        "Downloads remaining": Math.max(0, +s.download_limit - count(i.used)),
        "Access check": "Payment and buyer identity still required",
      },
    }),
  },
  discounts_coupons: {
    title: "Preview a coupon",
    fields: { code: ["Coupon code", "PRINT15"], total },
    run: (s, i) => {
      const amount = count(i.total),
        eligible = amount >= +s.min_total,
        discount = eligible ? Math.floor((amount * +s.rate_percent) / 100) : 0;
      return {
        rows: {
          Coupon: i.code,
          Eligible: eligible,
          Discount: money(discount),
          "Discounted subtotal": money(amount - discount),
        },
      };
    },
  },
  shipping: {
    title: "Estimate postage",
    fields: { total, weight: ["Package weight in grams", "1250", "number"] },
    run: (s, i) => {
      const units = Math.ceil(count(i.weight) / 1000),
        free = +s.free_cents > 0 && count(i.total) >= +s.free_cents;
      return {
        rows: {
          "Billable kilograms": units,
          "Free shipping": free,
          Postage: money(free ? 0 : +s.base_cents + units * +s.per_kilo),
        },
      };
    },
  },
  taxes: {
    title: "Calculate line tax",
    fields: { total, quantity: ["Identical lines", "2", "number"] },
    run: (s, i) => {
      const n = count(i.quantity, 1000),
        a = count(i.total),
        inc = s.price_mode === "inclusive",
        rate = +s.rate_bps;
      check(n > 0, "Enter at least one line.");
      const tax = Math.round((a * rate) / (inc ? 10000 + rate : 10000)),
        net = inc ? a - tax : a;
      return {
        rows: {
          "Net amount": money(net * n),
          "Tax per line": money(tax),
          "Total tax": money(tax * n),
          "Invoice total": money((net + tax) * n),
        },
      };
    },
  },
  affiliate_manager: {
    title: "Calculate a commission",
    fields: {
      partner: ["Partner reference", "Studio Guild"],
      total,
      refund: ["Refund in cents", "500", "number"],
      date: start,
    },
    run: (s, i) => {
      const base = count(i.total) - count(i.refund);
      check(base >= 0, "Refund cannot exceed subtotal.");
      return {
        rows: {
          Partner: i.partner,
          "Eligible sales": money(base),
          Commission: money(Math.floor((base * +s.commission_bps) / 10000)),
          "Review on": shift(i.date, +s.hold_days),
        },
      };
    },
  },
  directories: {
    title: "Prepare a public listing",
    fields: {
      name: ["Listing name", "Ink and Paper"],
      area: ["Location", "Detroit"],
      contact: ["Public email", "studio@example.test", "email"],
    },
    run: (s, i) => ({
      rows: {
        Listing: i.name,
        Category: s.listing_type,
        Location: i.area,
        ...(s.show_contact
          ? { Contact: address(i.contact) }
          : { Contact: "Hidden" }),
      },
      href: "/cms/content/new",
      action: "Open a new draft",
    }),
  },
  crm: {
    title: "Prepare a contact follow-up",
    fields: {
      name: ["Contact", "Alex Morgan"],
      email: ["Email", "alex@example.test", "email"],
      date: start,
    },
    run: (s, i) => ({
      rows: {
        Name: i.name,
        Email: address(i.email),
        Stage: s.lead_stage,
        "Follow up": shift(i.date, +s.follow_days),
      },
    }),
  },
  community: {
    title: "Triage a discussion",
    fields: {
      thread: ["Thread", "Workshop questions"],
      reports: ["Reports", "3", "number"],
      age: ["Hours waiting", "2", "number"],
    },
    run: (s, i) => ({
      rows: {
        Thread: i.thread,
        Priority: count(i.reports) >= +s.report_limit ? "Escalate" : "Normal",
        "Remaining hours": Math.max(0, +s.age_hours - count(i.age)),
      },
    }),
  },
  comments: {
    title: "Check a reply before moderation",
    fields: { body },
    run: (s, i) => {
      const links = (i.body.match(/(?:https?:\/\/|www\.)/gi) || []).length,
        size = Array.from(i.body).length;
      return {
        rows: {
          Links: links,
          Characters: size,
          Recommendation:
            size > +s.character_limit
              ? "Ask for a shorter reply"
              : links > +s.link_limit
                ? "Review links"
                : "Review for publication",
        },
      };
    },
  },
  "client-portal": {
    title: "Prepare a project update",
    fields: {
      project: ["Project", "Studio website"],
      message: [
        "Client update",
        "The first layout is ready for review.",
        "multiline",
      ],
      date: start,
    },
    run: (s, i) => ({
      rows: {
        Project: i.project,
        Audience: s.audience,
        Message: i.message,
        "Review by": shift(i.date, +s.review_days),
      },
    }),
  },
  backup_restore: {
    title: "Plan snapshot storage",
    fields: { size: ["Database size in MiB", "320", "number"], date: start },
    run: (s, i) => ({
      rows: {
        "Snapshot count": +s.daily_copies + +s.weekly_copies,
        "Storage before compression":
          (
            (count(i.size) * (+s.daily_copies + +s.weekly_copies)) /
            1024
          ).toFixed(2) + " GiB",
        "Next weekly snapshot": s.weekly_copies ? shift(i.date, 7) : "Disabled",
        Scope: "Database only. Back up media separately.",
      },
    }),
  },
  security_center: {
    title: "Triage review evidence",
    fields: {
      finding: ["Finding", "Dependency update"],
      severity: ["Severity", "high", ["low", "medium", "high", "critical"]],
      age: ["Age in days", "10", "number"],
    },
    run: (s, i) => {
      const order = ["low", "medium", "high", "critical"];
      return {
        rows: {
          Finding: i.finding,
          Fresh: count(i.age) <= +s.max_age,
          "Needs review":
            order.indexOf(i.severity) >= order.indexOf(String(s.severity)),
        },
      };
    },
  },
  performance: {
    title: "Check a page budget",
    fields: {
      page: ["Page path", "/articles/welcome"],
      time: ["Measured milliseconds", "730", "number"],
      size: ["Measured KiB", "485", "number"],
    },
    run: (s, i) => ({
      rows: {
        Page: safeRoute(i.page),
        "Response over budget (ms)": Math.max(
          0,
          count(i.time) - +s.response_ms,
        ),
        "Transfer over budget (KiB)": Math.max(0, count(i.size) - +s.size_kib),
      },
    }),
  },
  privacy_manager: {
    title: "Schedule a privacy request",
    fields: {
      reference: ["Request reference", "Request 142"],
      kind: ["Request", "Export", ["Export", "Erasure", "Correction"]],
      date: start,
    },
    run: (s, i) => {
      check(
        +s.reminder_days <= +s.response_days,
        "Reminder must fall inside the response window.",
      );
      return {
        rows: {
          Request: i.reference,
          Type: i.kind,
          Reminder: shift(i.date, +s.response_days - +s.reminder_days),
          "Internal target": shift(i.date, +s.response_days),
        },
      };
    },
  },
  automation: {
    title: "Preview a retry schedule",
    fields: { event: ["Trigger", "entry.published"] },
    run: (s, i) => {
      const delays = Array.from(
        { length: Math.min(10, +s.attempts) },
        (_, i) => (i === 0 ? "Now" : (2 ** i - 1) * +s.delay_minutes + " min"),
      );
      return {
        rows: { Event: i.event, "Attempts after trigger": delays.join(" → ") },
      };
    },
  },
  ai_editorial_assistant: {
    title: "Prepare an editorial brief",
    fields: {
      entry: ["Source entry ID", "1", "number"],
      brief: [
        "Instructions",
        "Summarize the workshop for a first-time visitor.",
        "multiline",
      ],
    },
    run: (s, i) => {
      check(
        count(i.entry) > 0 && i.brief.length >= 10 && i.brief.length < 1400,
        "Choose a source entry and provide 10–1399 characters of instructions.",
      );
      const brief = i.brief + " Target " + s.max_words + " words.";
      return {
        rows: { Task: s.task, Source: i.entry, Brief: brief },
        data: {
          mode: s.task,
          sources: [+i.entry],
          brief,
          allow_provider: false,
        },
      };
    },
  },
  publishing_house: {
    title: "Create a publication handoff",
    fields: { title: subject, owner: ["Editor", "Sam"], date: start },
    run: (s, i) => ({
      rows: {
        Title: i.title,
        Editor: i.owner,
        Channel: s.channels,
        "Target date": shift(i.date, 0),
        Stage: s.review_required ? "Pending review" : "Prepared",
      },
    }),
  },
  accessibility: {
    title: "Check color contrast",
    fields: {
      ink: ["Text", "#324c40", "color"],
      paper: ["Background", "#ffffff", "color"],
    },
    run: (s, i) => {
      const r = ratio(i.ink) / ratio(i.paper),
        value = Math.max(r, 1 / r),
        required =
          s.contrast_level === "AAA"
            ? s.text_size === "large"
              ? 4.5
              : 7
            : s.text_size === "large"
              ? 3
              : 4.5;
      return {
        rows: {
          Ratio: value.toFixed(2) + ":1",
          Required: required + ":1",
          Pass: value >= required,
        },
        href: article,
        action: "Audit an entry",
      };
    },
  },
  activity_log: {
    title: "Find changes",
    fields: { actor: ["Actor", "user:1"] },
    run: (s, i) => ({
      rows: {
        Actor: i.actor,
        Action: s.action_filter,
        "Review from": shift(
          new Date().toISOString().slice(0, 10),
          1 - +s.review_days,
        ),
      },
      href:
        "/cms/activity?" +
        new URLSearchParams({
          actor: i.actor,
          action: String(s.action_filter),
        }),
      action: "Open filtered log",
    }),
  },
  agent_control_center: {
    title: "Review assignment scope",
    fields: {
      agent: ["Agent", "Editorial observer"],
      caps: [
        "Capabilities, one per line",
        "content/list\nseo/audit-summary",
        "multiline",
      ],
      date: start,
    },
    run: (s, i) => {
      const caps = new Set(i.caps.split(/\s+/));
      return {
        rows: {
          Agent: i.agent,
          "Unique capabilities": caps.size,
          "Within budget": caps.size <= +s.allowance,
          "Review at": shift(i.date, 0, +s.review_hours),
        },
        href: "/cms/ai",
        action: "Review permissions",
      };
    },
  },
  analytics: {
    title: "Run an analytics report",
    fields: { page: ["Page path", "/"] },
    run: (s, i) => {
      const to = new Date().toISOString().slice(0, 10),
        from = shift(to, 1 - +s.report_days);
      check(i.page === "/" || safeRoute(i.page), "Enter a local page.");
      return {
        rows: { From: from, Through: to, Grouping: s.grouping, Page: i.page },
        href:
          "/cms/analytics?" +
          new URLSearchParams({
            from,
            to,
            group: String(s.grouping),
            path: i.page,
          }),
        action: "Run filtered report",
      };
    },
  },
  bookings: {
    title: "Plan appointment capacity",
    fields: { minutes: ["Available minutes", "480", "number"] },
    run: (s, i) => {
      const mins = count(i.minutes, 1440),
        length = +s.slot_minutes + +s.buffer_minutes,
        n = Math.floor((mins + +s.buffer_minutes) / length);
      return {
        rows: {
          Appointments: n,
          "Minutes per cycle": length,
          "Unused minutes": mins - Math.max(0, n * length - +s.buffer_minutes),
        },
      };
    },
  },
  content_blocks: {
    title: "Prepare a heading block",
    fields: { title: subject },
    run: (s, i) => ({
      rows: {
        Heading: i.title,
        Level: s.heading_level,
        Alignment: s.alignment,
      },
      href: "/cms/content/new",
      action: "Open page editor",
    }),
  },
  content_models: {
    title: "Plan a content field",
    fields: { name: ["Field label", "Workshop date"] },
    run: (s, i) => {
      const field = i.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_|_$/g, "");
      check(
        /^[a-z][a-z0-9_]{0,62}$/.test(field),
        "Use a short label beginning with a letter.",
      );
      return {
        rows: { Field: field, Type: s.model_kind, Required: s.mandatory },
        href: article,
        action: "Open model designer",
      };
    },
  },
  content_templates: {
    title: "Draft a reusable outline",
    fields: { title: subject },
    run: (s, i) => {
      const headings =
        s.pattern === "article"
          ? ["Introduction", "Details", "Further reading"]
          : s.pattern === "workshop"
            ? ["What to bring", "Schedule", "Registration"]
            : ["What changed", "Next steps"];
      const outline = headings
        .map((h) => "#".repeat(Number(String(s.heading_level)[1])) + " " + h)
        .join("\n\n");
      return {
        rows: { Title: i.title, Outline: outline },
        data: {
          schema: "kujo.studio.pattern/v1",
          type: "page",
          title: i.title,
          excerpt: "",
          body: outline,
        },
        href: "/cms/content/new",
        action: "Open a new draft",
      };
    },
  },
  custom_fields: {
    title: "Validate a field value",
    fields: { value: ["Value", "Workshop"] },
    run: (s, i) => {
      const v = i.value;
      const ok = !v
        ? !s.mandatory
        : s.field_type === "number"
          ? Number.isFinite(Number(v))
          : s.field_type === "date"
            ? shift(v, 0) === v
            : true;
      return {
        rows: { Type: s.field_type, Required: s.mandatory, Valid: ok },
        href: article,
        action: "Edit content",
      };
    },
  },
  donations: {
    title: "Track a fundraising goal",
    fields: { raised: ["Confirmed gifts in cents", "25000", "number"] },
    run: (s, i) => {
      const left = Math.max(0, +s.goal_cents - count(i.raised, 100000000));
      return {
        rows: {
          Remaining: money(left),
          "Gifts at suggested amount": Math.ceil(left / +s.suggested_cents),
        },
      };
    },
  },
  events: {
    title: "Check seat availability",
    fields: {
      booked: ["Seats taken", "78", "number"],
      party: ["Requested seats", "4", "number"],
    },
    run: (s, i) => {
      const left = Math.max(0, +s.capacity - count(i.booked)),
        n = count(i.party);
      check(n > 0, "Request at least one seat.");
      return {
        rows: {
          "Open seats": left,
          "Party status":
            n <= left
              ? "Fits"
              : s.waitlist
                ? "Offer waitlist"
                : "No availability",
        },
      };
    },
  },
  forms_builder: {
    title: "Estimate inbox workload",
    fields: { pending: ["Pending submissions", "12", "number"] },
    run: (s, i) => ({
      rows: {
        "Estimated minutes": count(i.pending) * +s.minutes_each,
        Backlog:
          +i.pending >= +s.pending_limit
            ? "Review now"
            : "Below alert threshold",
      },
      href: "/cms/forms",
      action: "Check submission counts",
    }),
  },
  job_board: {
    title: "Set a listing window",
    fields: { job: ["Job title", "Studio designer"], date: start },
    run: (s, i) => ({
      rows: {
        Role: i.job,
        Workplace: s.workplace,
        Closes: shift(i.date, +s.open_days),
      },
      href: "/cms/content/new",
      action: "Open entry editor",
    }),
  },
  lead_manager: {
    title: "Plan lead follow-up",
    fields: { name: ["Lead reference", "Inquiry 31"], date: start },
    run: (s, i) => ({
      rows: {
        Lead: i.name,
        Channel: s.default_channel,
        "Due from midnight UTC": shift(i.date, 0, +s.response_hours),
      },
    }),
  },
  learning_management: {
    title: "Score an assessment",
    fields: {
      correct: ["Correct answers", "8", "number"],
      questions: ["Questions", "10", "number"],
      used: ["Attempts used", "1", "number"],
    },
    run: (s, i) => {
      const n = count(i.questions),
        correct = count(i.correct);
      check(n > 0 && correct <= n, "Check the number of correct answers.");
      return {
        rows: {
          Score: ((100 * correct) / n).toFixed(1) + "%",
          Passed: (100 * correct) / n >= +s.passing_percent,
          "Attempts left": Math.max(0, +s.attempt_limit - count(i.used)),
        },
      };
    },
  },
  localization: {
    title: "Prepare a translation pair",
    fields: { group: ["Translation group", "prints"] },
    run: (s, i) => ({
      rows: {
        Group: i.group,
        Source: s.source_locale,
        Target: s.target_locale,
        "Translation needed": s.source_locale !== s.target_locale,
      },
      href: "/cms/localization",
      action: "Check translation status",
    }),
  },
  media_manager: {
    title: "Review a cover image",
    fields: {
      size: ["Size in KiB", "320", "number"],
      alt: ["Description", "Ink and paper on a workbench"],
    },
    run: (s, i) => ({
      rows: {
        "Within budget": count(i.size) <= +s.max_kib,
        "Description check": !s.alt_required || !!i.alt,
      },
      href: article,
      action: "Choose an entry",
    }),
  },
  newsletter: {
    title: "Plan sending batches",
    fields: { recipients: ["Confirmed recipients", "450", "number"] },
    run: (s, i) => {
      const batches = Math.ceil(count(i.recipients) / +s.send_size);
      return {
        rows: {
          Batches: batches,
          "Minutes to final batch": Math.max(0, batches - 1) * +s.pause_minutes,
        },
      };
    },
  },
  page_builder: {
    title: "Check content width",
    fields: { width: ["Maximum content width", "1180", "number"] },
    run: (s, i) => {
      const view = (
        { phone: 390, tablet: 768, desktop: 1440 } as Record<string, number>
      )[String(s.preview_width)];
      return {
        rows: {
          "Viewport (px)": view,
          "Usable width (px)": Math.max(
            0,
            Math.min(count(i.width), view - 2 * +s.gutter),
          ),
        },
        href: "/cms/content/new",
        action: "Open page editor",
      };
    },
  },
  payments: {
    title: "Compare two payment totals",
    fields: {
      order: ["Order amount in cents", "8500", "number"],
      paid: ["Provider amount in cents", "8450", "number"],
    },
    run: (s, i) => {
      const diff = count(i.paid) - count(i.order);
      return {
        rows: {
          Currency: s.currency,
          Difference: money(diff),
          Review:
            Math.abs(diff) > +s.tolerance_cents
              ? "Check provider receipt"
              : "Within tolerance",
        },
      };
    },
  },
  "popup-builder": {
    title: "Preview a promotion",
    fields: { title: subject, body, date: start },
    run: (s, i) => ({
      rows: {
        Title: i.title,
        Message: i.body,
        Trigger: s.trigger,
        "Eligible again": shift(i.date, +s.cooldown_days),
      },
    }),
  },
  redirect_manager: {
    title: "Check a redirect",
    fields: {
      from: ["Old path", "/old-page"],
      to: ["New path", "/pages/print-weekend"],
    },
    run: (s, i) => {
      check(
        safeRoute(i.from) !== safeRoute(i.to),
        "Choose two different paths.",
      );
      return {
        rows: {
          From: i.from,
          To: i.to,
          Status: s.redirect_code,
          "Keep query": s.keep_query,
        },
        href: article,
        action: "Edit published slugs",
      };
    },
  },
  reviews_testimonials: {
    title: "Review a testimonial",
    fields: {
      rating: ["Rating", "5", "number"],
      consent: ["Permission", "No", ["Yes", "No"]],
      body,
    },
    run: (s, i) => {
      const rating = count(i.rating, 5);
      check(rating >= 1, "Rating must be between 1 and 5.");
      return {
        rows: {
          Quote: i.body,
          "Meets rating target": rating >= +s.rating_floor,
          "Consent check": s.require_consent
            ? "Required"
            : "Verify before publishing",
          "Eligible for review":
            rating >= +s.rating_floor && i.consent === "Yes",
        },
      };
    },
  },
  schema_builder: {
    title: "Generate structured data",
    fields: { title: subject },
    run: (s, i) => ({
      rows: { Name: i.title, Type: s.schema_type, Language: s.language },
      data: {
        "@context": "https://schema.org",
        "@type": s.schema_type,
        name: i.title,
        inLanguage: s.language,
      },
      href: "/cms/seo",
      action: "Edit SEO",
    }),
  },
  search: {
    title: "Test a search against titles",
    fields: {
      query: ["Search", "studio"],
      titles: [
        "Titles, one per line",
        "Open studio weekend\nGallery opening\nStudio workshop",
        "multiline",
      ],
    },
    run: (s, i) => {
      const words = i.query.toLowerCase().split(/\s+/);
      const hits = i.titles.split("\n").filter((t) => {
        const title = t.toLowerCase();
        return s.match_mode === "exact"
          ? title === i.query.toLowerCase()
          : s.match_mode === "any"
            ? words.some((w) => title.includes(w))
            : words.every((w) => title.includes(w));
      });
      return {
        rows: {
          Matched: hits.length,
          Titles: hits.slice(0, +s.result_limit).join("\n") || "No matches",
        },
      };
    },
  },
  seo_toolkit: {
    title: "Check search copy",
    fields: { title: subject, body },
    run: (s, i) => ({
      rows: {
        "Title characters left": +s.title_limit - Array.from(i.title).length,
        "Description characters left":
          +s.description_limit - Array.from(i.body).length,
      },
      href: "/cms/seo",
      action: "Audit published content",
    }),
  },
  subscriptions: {
    title: "Plan a renewal",
    fields: { date: start },
    run: (s, i) => {
      const next = renew(
        i.date,
        s.billing_cycle === "monthly"
          ? 1
          : s.billing_cycle === "quarterly"
            ? 3
            : 12,
      );
      return {
        rows: {
          Renewal: next,
          Reminder: shift(next, -Number(s.reminder_days)),
        },
      };
    },
  },
};
export function preview(key: string, settings: Options, input: Inputs) {
  check(Object.hasOwn(tools, key), "Unknown workspace.");
  const cleaned: Inputs = {};
  for (const [name, [label, , kind]] of Object.entries(tools[key].fields)) {
    const value = input[name]?.trim() ?? "";
    check(
      value.length <= (kind === "multiline" ? 16000 : 256),
      label + " is too long.",
    );
    check(
      value || name === "alt" || name === "value",
      "Enter " + label.toLowerCase() + ".",
    );
    if (Array.isArray(kind))
      check(kind.includes(value), "Choose " + label.toLowerCase() + ".");
    cleaned[name] = value;
  }
  return tools[key].run(settings, cleaned);
}
