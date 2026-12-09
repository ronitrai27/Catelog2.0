"use client";

import React from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { Loupe } from "@lucasmarkes/hairline/react";
import { Star, ThumbsUp, Trash2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { fmtDate } from "@/lib/agent-display";
import { AgentRating } from "../agent-rating";
import { refreshAgentPage } from "@/app/actions/agent-page-cache";
import { api } from "../../../../../convex/_generated/api";

type ReviewItem = {
  id: string;
  userName: string;
  userAvatar: string | null;
  rating: number;
  comment: string;
  likes: number;
  createdAt: number;
  isOwner: boolean;
  isMine?: boolean;
};

const LIKED_KEY = "catelog:liked-reviews";
const MAX_COMMENT = 1000;
const PAGE_SIZE = 8;

function readLiked(): Set<string> {
  try {
    return new Set(
      JSON.parse(localStorage.getItem(LIKED_KEY) ?? "[]") as string[],
    );
  } catch {
    return new Set();
  }
}

function writeLiked(set: Set<string>) {
  try {
    localStorage.setItem(LIKED_KEY, JSON.stringify([...set]));
  } catch {
    // private mode; likes still count, they just are not remembered
  }
}

const errMessage = (e: unknown, fallback: string) =>
  e instanceof ConvexError &&
  typeof (e.data as { message?: string })?.message === "string"
    ? (e.data as { message: string }).message
    : fallback;

/** Five stars, each filled in proportion to the value, so halves show as half stars. */
function Stars({ value, size = "size-4" }: { value: number; size?: string }) {
  return (
    <span
      className="inline-flex items-center gap-0.5"
      aria-label={`${value} out of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map((n) => {
        const fill = Math.max(0, Math.min(1, value - (n - 1))) * 100;
        return (
          <span key={n} className={`relative ${size}`} aria-hidden>
            <Star
              className={`absolute inset-0 ${size} text-primary`}
              strokeWidth={1.5}
            />
            <span
              className="absolute inset-0 overflow-hidden"
              style={{ width: `${fill}%` }}
            >
              <Star
                className={`${size} fill-primary text-primary`}
                strokeWidth={1.5}
              />
            </span>
          </span>
        );
      })}
    </span>
  );
}

/** Pick 1 to 5 in half steps: the left half of a star is x.5, the right half is x.0. */
function StarInput({
  value,
  onChange,
  onHover,
}: {
  value: number;
  onChange: (n: number) => void;
  onHover: (n: number) => void;
}) {
  const [hover, setHover] = React.useState(0);
  const shown = hover || value;
  const valueAt = (n: number, e: React.MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const v = e.clientX - r.left < r.width / 2 ? n - 0.5 : n;
    return Math.max(1, v);
  };
  return (
    <div
      className="inline-flex items-center gap-1"
      onMouseLeave={() => {
        setHover(0);
        onHover(0);
      }}
      role="radiogroup"
      aria-label="Rating"
    >
      {[1, 2, 3, 4, 5].map((n) => {
        const fill = Math.max(0, Math.min(1, shown - (n - 1))) * 100;
        return (
          <button
            key={n}
            type="button"
            aria-label={`${n} stars`}
            onMouseMove={(e) => {
              const v = valueAt(n, e);
              setHover(v);
              onHover(v);
            }}
            onClick={(e) => onChange(valueAt(n, e))}
            className="relative size-6 rounded outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Star
              className="absolute inset-0 size-6 text-muted-foreground/50"
              strokeWidth={1.5}
            />
            <span
              className="absolute inset-0 overflow-hidden"
              style={{ width: `${fill}%` }}
            >
              <Star
                className="size-6 fill-amber-400 text-amber-400"
                strokeWidth={1.5}
              />
            </span>
          </button>
        );
      })}
    </div>
  );
}

function Avatar({ src, name }: { src: string | null; name: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={name}
      className="size-8 shrink-0 rounded-full object-cover"
    />
  ) : (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground">
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

/** Agents and skills share this UI; each has its own review table and functions. */
const reviewApi = (kind: "agent" | "skill") => (kind === "skill" ? api.skillReviews : api.reviews);

function ReviewForm({ slug, kind, onClose }: { slug: string; kind: "agent" | "skill"; onClose: () => void }) {
  const create = useMutation(reviewApi(kind).create as typeof api.reviews.create);
  const [rating, setRating] = React.useState(0);
  const [hover, setHover] = React.useState(0);
  const [comment, setComment] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  async function submit() {
    if (rating < 1) return toast.error("Pick a star rating first.");
    if (!comment.trim())
      return toast.error("Write a few words about your experience.");
    setBusy(true);
    try {
      await create({ slug, rating, comment });
      if (kind === "agent") await refreshAgentPage(slug);
      toast.success("Thanks for your review");
      onClose();
    } catch (e) {
      toast.error(errMessage(e, "Could not save your review."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <AgentRating value={hover || rating} align="left" />
        <StarInput value={rating} onChange={setRating} onHover={setHover} />
      </div>
      <Textarea
        value={comment}
        onChange={(e) => setComment(e.target.value.slice(0, MAX_COMMENT))}
        placeholder="What worked, what did not?"
        rows={3}
        className="resize-none"
        autoFocus
      />
      <div className="flex items-center justify-between">
        <span className="text-[11px] tabular-nums text-muted-foreground">
          {comment.length}/{MAX_COMMENT}
        </span>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button size="sm" onClick={submit} disabled={busy}>
            {busy ? "Posting…" : "Post review"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function ReviewRow({
  r,
  liked,
  onLike,
  onDelete,
}: {
  r: ReviewItem;
  liked: boolean;
  onLike: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const long = r.comment.length > 150 || r.comment.split("\n").length > 2;
  return (
    <li className="flex gap-3 px-4 py-2.5">
      <Avatar src={r.userAvatar} name={r.userName} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <p className="truncate text-[13px] font-semibold text-foreground">{r.userName}</p>
            {r.isOwner && (
              <span className="shrink-0 rounded-full bg-primary/10 px-1.5 py-px text-[10px] font-medium text-primary">
                Owner
              </span>
            )}
            <Stars value={r.rating} size="size-3" />
            <span className="text-[11px] font-medium tabular-nums text-foreground">{r.rating.toFixed(1)}</span>
          </div>
          <span className="shrink-0 text-[11px] text-muted-foreground">{fmtDate(r.createdAt)}</span>
        </div>
        <p
          className={`mt-0.5 whitespace-pre-wrap break-words text-[13px] leading-snug text-muted-foreground ${open ? "" : "line-clamp-2"}`}
        >
          {r.comment}
        </p>
        <div className="mt-1 flex items-center gap-3 text-[11px] text-foreground">
          <button
            type="button"
            onClick={onLike}
            aria-pressed={liked}
            className={`inline-flex items-center gap-1 hover:text-primary ${liked ? "text-yellow-500" : ""}`}
          >
            <ThumbsUp className={`size-3 ${liked ? "fill-yellow-500/20" : ""}`} />
            <span className="tabular-nums">{r.likes}</span>
          </button>
          {long && (
            <button type="button" onClick={() => setOpen((o) => !o)} className="text-muted-foreground hover:text-foreground">
              {open ? "Show less" : "Read more"}
            </button>
          )}
          {r.isMine && (
            <button type="button" onClick={onDelete} className="inline-flex items-center gap-1 hover:text-destructive">
              <Trash2 className="size-3" /> Delete
            </button>
          )}
        </div>
      </div>
    </li>
  );
}

/**
 * Reviews for the agent page. Rating and the first page come from the Redis-cached page; the list itself loads live,
 * latest 8 only. Saving or deleting a review drops the cached page so the average catches up.
 */
export function AgentReviews({
  slug,
  initial,
  kind = "agent",
  ratingAvg,
  ratingCount,
}: {
  slug: string;
  initial: ReviewItem[];
  kind?: "agent" | "skill";
  /** Shown in the box header when given. */
  ratingAvg?: number;
  ratingCount?: number;
}) {
  const R = reviewApi(kind) as typeof api.reviews;
  const status = useQuery(R.status, { slug });
  const {
    results,
    status: pageStatus,
  } = usePaginatedQuery(
    R.list,
    { slug },
    { initialNumItems: PAGE_SIZE },
  );
  const removeReview = useMutation(R.remove);
  const likeReview = useMutation(R.like);
  const [liked, setLiked] = React.useState<Set<string>>(new Set());
  React.useEffect(() => setLiked(readLiked()), []);

  const live = pageStatus !== "LoadingFirstPage";
  // Only the latest 8 are shown
  const items: ReviewItem[] = (live ? (results as ReviewItem[]) : initial).slice(0, PAGE_SIZE);

  async function onLike(r: ReviewItem) {
    const wasLiked = liked.has(r.id);
    const next = new Set(liked);
    if (wasLiked) next.delete(r.id);
    else next.add(r.id);
    setLiked(next);
    writeLiked(next);
    try {
      await likeReview({ reviewId: r.id as never, delta: wasLiked ? -1 : 1 });
    } catch (e) {
      setLiked(liked);
      writeLiked(liked);
      toast.error(errMessage(e, "Sign in to like reviews."));
    }
  }

  async function onDelete(r: ReviewItem) {
    try {
      await removeReview({ slug, reviewId: r.id as never });
      if (kind === "agent") await refreshAgentPage(slug);
      toast.success("Review deleted");
    } catch (e) {
      toast.error(errMessage(e, "Could not delete your review."));
    }
  }

  const [writing, setWriting] = React.useState(false);
  let formArea: React.ReactNode = null;
  if (status?.signedIn && status.canReview) {
    formArea = writing ? (
      <ReviewForm slug={slug} kind={kind} onClose={() => setWriting(false)} />
    ) : (
      <div>
        <Button size="sm" variant="default" onClick={() => setWriting(true)}>
          <Pencil className="size-3.5" />
          {status.mine ? "Add new review" : "Add review"}
        </Button>
      </div>
    );
  } else if (status?.signedIn && !status.canReview)
    formArea = (
      <p className="text-xs text-muted-foreground">
        {kind === "skill" ? "Reviews are unavailable for this skill." : "Run this agent once to leave a review."}
      </p>
    );
  else if (status && !status.signedIn)
    formArea = (
      <p className="text-xs text-muted-foreground">
        {kind === "skill" ? "Sign in to leave a review." : "Sign in and run this agent to leave a review."}
      </p>
    );

  const hasSummary = ratingAvg !== undefined && ratingCount !== undefined;
  return (
    <div className="overflow-hidden rounded-sm border border-neutral-300 bg-white dark:bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-300 bg-neutral-50 px-4 py-2.5 dark:bg-muted/40">
        {hasSummary ? (
          <div className="flex items-center gap-3">
            <span className="text-2xl font-semibold tabular-nums leading-none text-foreground">
              {ratingCount > 0 ? ratingAvg.toFixed(1) : "–"}
            </span>
            <div className="space-y-0.5">
              <Stars value={ratingCount > 0 ? ratingAvg : 0} size="size-3.5" />
              <p className="text-xs text-muted-foreground">
                {ratingCount > 0 ? `${ratingCount} review${ratingCount === 1 ? "" : "s"}` : "No reviews yet"}
              </p>
            </div>
          </div>
        ) : (
          <span className="text-sm font-medium text-foreground">Reviews</span>
        )}
        {!writing && <div className="shrink-0">{formArea}</div>}
      </div>

      {writing && <div className="border-b border-neutral-300 p-4">{formArea}</div>}

      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
          <div className="w-48 max-w-full">
            <Loupe />
          </div>
          <p className="text-sm text-muted-foreground">
            {kind === "skill" ? "No reviews yet. Be the first to review this skill!" : "No review yet, be first to use and review!"}
          </p>
        </div>
      ) : (
        <ul className="max-h-[32rem] divide-y divide-neutral-200 overflow-y-auto scrollbar-thin dark:divide-border">
          {items.map((r) => (
            <ReviewRow key={r.id} r={r} liked={liked.has(r.id)} onLike={() => onLike(r)} onDelete={() => onDelete(r)} />
          ))}
        </ul>
      )}
    </div>
  );
}
