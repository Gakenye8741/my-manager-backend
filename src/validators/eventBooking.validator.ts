import { z } from "zod";

// ==========================================
// 📅 EVENT VALIDATORS
// ==========================================

export const eventCategories = [
  "music",
  "conference",
  "workshop",
  "festival",
  "sports",
  "arts_theatre",
  "networking",
  "nightlife",
  "charity",
  "exhibition",
  "religious",
  "food_drink",
  "technology",
  "comedy",
  "other"
] as const;

// ✅ NEW: mirrors `eventStatusEnum` in the schema
export const eventStatuses = [
  "draft",
  "published",
  "upcoming",
  "ongoing",
  "completed",
  "cancelled",
  "postponed",
] as const;

// ✅ Base object kept separate so `.partial()` works for updates
//    (you can't call .partial() on a ZodEffects — which is what
//     .refine() returns — so refinements live only on `create`)
const baseEventValidator = z.object({
  orgId: z
    .number({ required_error: "Organization ID is required" })
    .int("Organization ID must be an integer"),

  venueId: z
    .number()
    .int("Venue ID must be an integer")
    .optional()
    .nullable(),

  title: z
    .string({ required_error: "Event title is required" })
    .trim()
    .min(3, "Event title must be at least 3 characters long")
    .max(255, "Event title cannot exceed 255 characters"),

  // ✅ NEW — optional; controller generates one if omitted
  slug: z
    .string()
    .trim()
    .min(3, "Slug must be at least 3 characters")
    .max(255, "Slug cannot exceed 255 characters")
    .optional(),

  description: z
    .string()
    .trim()
    .optional()
    .nullable(),

  // ✅ RENAMED: imageUrl → coverImageUrl (matches schema column)
  coverImageUrl: z
    .string()
    .url("Invalid cover image URL format")
    .optional()
    .nullable(),

  category: z
    .enum(eventCategories, {
      required_error: "Event category is required",
      invalid_type_error: "Invalid event category selected",
    })
    .default("other"),

  // ✅ REPLACED: `date` + `time` strings → `startTime` / `endTime` timestamps
  startTime: z.coerce.date({
    required_error: "Event start time is required",
    invalid_type_error: "Invalid start time — use ISO 8601",
  }),

  endTime: z.coerce.date({
    required_error: "Event end time is required",
    invalid_type_error: "Invalid end time — use ISO 8601",
  }),

  // ✅ NEW — IANA timezone
  timezone: z
    .string()
    .trim()
    .max(64, "Timezone cannot exceed 64 characters")
    .default("UTC"),

  // ✅ NEW — pricing / stock
  currency: z
    .string()
    .trim()
    .length(3, "Currency must be a 3-letter ISO code")
    .toUpperCase()
    .default("USD"),

  ticketPrice: z
    .number()
    .nonnegative("Ticket price cannot be negative")
    .multipleOf(0.01, "Ticket price can have at most 2 decimal places")
    .optional()
    .nullable(), // null = free event

  ticketsTotal: z
    .number({ required_error: "Total tickets is required" })
    .int("Total tickets must be an integer")
    .positive("Total tickets must be greater than 0"),

  maxTicketsPerOrder: z
    .number()
    .int("Max tickets per order must be an integer")
    .positive("Max tickets per order must be greater than 0")
    .optional()
    .nullable(),

  salesStartAt: z.coerce.date().optional().nullable(),
  salesEndAt: z.coerce.date().optional().nullable(),

  // ✅ UPDATED — matches eventStatuses; defaults to draft
  status: z.enum(eventStatuses).default("draft"),

  // ✅ NEW — policies
  cancellationPolicy: z.string().trim().optional().nullable(),
  refundPolicy: z.string().trim().optional().nullable(),
  transferPolicy: z.string().trim().optional().nullable(),

  ageRestriction: z
    .number()
    .int("Age restriction must be an integer")
    .nonnegative("Age restriction cannot be negative")
    .optional()
    .nullable(),

  requiresId: z.boolean().default(false),

  // ✅ NEW — contact / links
  contactEmail: z
    .string()
    .trim()
    .email("Invalid contact email format")
    .optional()
    .nullable(),

  contactPhone: z
    .string()
    .trim()
    .max(32, "Contact phone cannot exceed 32 characters")
    .optional()
    .nullable(),

  externalUrl: z
    .string()
    .url("Invalid external URL format")
    .optional()
    .nullable(),

  // ✅ NEW — online events
  isOnline: z.boolean().default(false),
  streamUrl: z
    .string()
    .url("Invalid stream URL format")
    .optional()
    .nullable(),
});

export const createEventValidator = baseEventValidator
  // ✅ endTime must be after startTime
  .refine((data) => data.endTime > data.startTime, {
    message: "End time must be after start time ⏰",
    path: ["endTime"],
  })
  // ✅ sales window sanity
  .refine(
    (data) => {
      if (!data.salesStartAt || !data.salesEndAt) return true;
      return data.salesEndAt > data.salesStartAt;
    },
    {
      message: "Sales end time must be after sales start time",
      path: ["salesEndAt"],
    }
  )
  // ✅ online events must provide a stream URL
  .refine(
    (data) => {
      if (!data.isOnline) return true;
      return Boolean(data.streamUrl?.trim());
    },
    {
      message: "Stream URL is required for online events 🎥",
      path: ["streamUrl"],
    }
  );

// ✅ .partial() on the base ZodObject — cross-field refinements
//    are intentionally skipped on partial updates (payload may
//    contain only one of the pair).
export const updateEventValidator = baseEventValidator.partial();

export const updateEventStatusValidator = z.object({
  status: z.enum(eventStatuses, {
    required_error: "Event status is required",
  }),
});

/* ==========================================
 * 🎫 BOOKING VALIDATORS
 * ========================================== */

// NEW — one row of the cart
export const bookingLineValidator = z.object({
  ticketTypeId: z
    .number({ required_error: "Ticket Type ID is required" })
    .int("Ticket Type ID must be an integer")
    .positive("Ticket Type ID must be greater than zero"),

  quantity: z
    .number({ required_error: "Quantity is required" })
    .int("Quantity must be a whole number")
    .min(1, "Quantity must be at least 1"),
});

export const createBookingValidator = z
  .object({
    eventId: z
      .number({ required_error: "Event ID is required" })
      .int("Event ID must be an integer")
      .positive("Event ID must be greater than zero"),

    // NEW — multi-ticket-type cart
    lines: z
      .array(bookingLineValidator)
      .min(1, "At least one ticket line is required")
      .optional()
      .nullable(),

    // Legacy single-type fields (still accepted when `lines` is missing)
    ticketTypeId: z
      .number()
      .int("Ticket Type ID must be an integer")
      .positive("Ticket Type ID must be greater than zero")
      .optional()
      .nullable(),

    quantity: z
      .number()
      .int("Quantity must be a whole number")
      .min(1, "Quantity must be at least 1")
      .optional()
      .nullable(),

    digitalId: z
      .number()
      .int()
      .positive()
      .optional()
      .nullable(),

    // Payer / primary customer
    guestName: z
      .string()
      .trim()
      .min(1, "Guest name cannot be empty")
      .max(255)
      .optional()
      .nullable(),

    guestEmail: z
      .string()
      .trim()
      .email("Invalid guest email format")
      .optional()
      .nullable(),

    guestPhone: z
      .string()
      .trim()
      .min(1, "Guest phone cannot be empty")
      .max(20)
      .optional()
      .nullable(),

    // Individual attendee details for each ticket
    attendees: z
      .array(
        z.object({
          name: z
            .string()
            .trim()
            .min(1, "Attendee name cannot be empty")
            .max(255)
            .optional()
            .nullable(),

          email: z
            .string()
            .trim()
            .email("Invalid attendee email format")
            .optional()
            .nullable(),

          phone: z
            .string()
            .trim()
            .min(1, "Attendee phone cannot be empty")
            .max(20)
            .optional()
            .nullable(),
        })
      )
      .optional()
      .nullable(),

    idempotencyKey: z
      .string()
      .trim()
      .min(1)
      .max(255)
      .optional()
      .nullable(),
  })
  // Must supply either `lines` OR (`ticketTypeId` + `quantity`)
  .refine(
    (data) => {
      const hasLines = Array.isArray(data.lines) && data.lines.length > 0;
      const hasLegacy =
        data.ticketTypeId !== undefined &&
        data.ticketTypeId !== null &&
        data.quantity !== undefined &&
        data.quantity !== null;

      return hasLines || hasLegacy;
    },
    {
      message:
        "Provide either a `lines` array (multi-ticket) or both `ticketTypeId` and `quantity` (single ticket) 🎟️",
      path: ["lines"],
    }
  )
  // Guest details are only required when not logged in
  .refine(
    (data) => {
      const hasDigitalId =
        data.digitalId !== undefined &&
        data.digitalId !== null;

      if (hasDigitalId) {
        return true;
      }

      return Boolean(
        data.guestName?.trim() &&
        data.guestEmail?.trim() &&
        data.guestPhone?.trim()
      );
    },
    {
      message:
        "Guest name, email, and phone number are required for guest checkouts when not logged in 📝",
      path: ["guestEmail"],
    }
  );

export const updateBookingStatusValidator = z.object({
  bookingStatus: z.enum(
    ["Pending", "Confirmed", "Cancelled", "Refunded"],
    {
      required_error: "Booking status is required",
    }
  ),
});

/* ==========================================
 * 🔤 TYPE EXPORTS FOR CONTROLLERS & SERVICES
 * ========================================== */

export type TCreateEvent = z.infer<typeof createEventValidator>;
export type TUpdateEvent = z.infer<typeof updateEventValidator>;
export type TUpdateEventStatus = z.infer<
  typeof updateEventStatusValidator
>;

export type TCreateBooking = z.infer<
  typeof createBookingValidator
>;

export type TBookingLine = z.infer<typeof bookingLineValidator>;

export type TUpdateBookingStatus = z.infer<
  typeof updateBookingStatusValidator
>;