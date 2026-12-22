import { describe, expect, it } from "vite-plus/test";

import { videoMimeType } from "./video.ts";

describe("videoMimeType", () => {
  it("recognizes a saved video with a generic picker MIME type", () => {
    expect(videoMimeType({ name: "Recording.MOV", mimeType: "application/octet-stream" })).toBe(
      "video/quicktime",
    );
  });

  it("keeps an explicit video MIME type authoritative and removes parameters", () => {
    expect(videoMimeType({ name: "recording.mp4", mimeType: " VIDEO/WebM; codecs=vp9 " })).toBe(
      "video/webm",
    );
  });

  it.each(["README", "report.pdf", "file.constructor", "file.__proto__"])(
    "does not mistake %s for a video",
    (name) => {
      expect(videoMimeType({ name, mimeType: "application/octet-stream" })).toBeNull();
    },
  );

  it("keeps a declared non-video MIME type instead of inferring from the extension", () => {
    expect(videoMimeType({ name: "recording.mp4", mimeType: "application/pdf" })).toBeNull();
    expect(videoMimeType({ name: "recording.mp4", mimeType: "image/png" })).toBeNull();
  });
});

it("recognizes MPEG transport-stream recordings without treating TypeScript files as video", () => {
  expect(videoMimeType({ name: "clamp.mts", mimeType: "application/octet-stream" })).toBeNull();
  expect(videoMimeType({ name: "recording.m2t", mimeType: "video/mp2t" })).toBe("video/mp2t");
  expect(videoMimeType({ name: "clip.m2ts", mimeType: "video/mp2t" })).toBe("video/mp2t");
  expect(videoMimeType({ name: "clip.m2ts", mimeType: "" })).toBe("video/mp2t");
  expect(videoMimeType({ name: "clip.m2t", mimeType: "application/octet-stream" })).toBe(
    "video/mp2t",
  );
});
