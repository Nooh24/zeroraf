// Profile picture: the user's photo, or the first letter on the profile colour.

import type { Profile } from "../types";
import { fileUrl } from "../api";

export function Avatar({ profile, small, fallback }: { profile: Profile; small?: boolean; fallback?: string | number }) {
  const src = profile.avatar ? fileUrl(profile.avatar, profile.avatarV ?? 0) : null;
  return (
    <span className={`avatar ${small ? "small" : ""}`} style={{ background: profile.color }}>
      {src ? <img src={src} alt="" draggable={false} /> : profile.name.trim().charAt(0) || fallback}
    </span>
  );
}
