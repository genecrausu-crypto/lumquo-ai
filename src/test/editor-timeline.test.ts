import { describe, expect, it } from "vitest";
import { parseScript, scriptProblem } from "@/lib/animated-video";
import { drawnClips, totalLength, clampTrim, moveClip, editorContentProblem } from "@/lib/editor-timeline";

describe("saved Lumquo scenes in the editor", () => {
  it("imports every scene in order without changing the saved story", () => {
    const scenes = parseScript("A whale swims.\nA boat sails.");
    const clips = drawnClips(scenes,"paper");
    expect(clips).toHaveLength(2);
    expect(clips[0]?.scene).toEqual(scenes[0]);
    expect(clips[0]?.style).toBe("paper");
    expect(totalLength(clips)).toBe(30);
    expect(moveClip(clips,1,-1)[0]?.scene).toEqual(scenes[1]);
    expect(scenes[0]?.narration).toBe("A whale swims.");
  });
  it("trims drawn scenes within their original duration", () => {
    const clips=drawnClips(parseScript("A whale swims."),"paper");
    const [start,end]=clampTrim(2,8,15);
    expect(totalLength(clips.map(clip=>({...clip,start,end})))).toBe(6);
  });
  it("blocks sexual overlay text from export", () => {
    const clips=drawnClips(parseScript("A whale swims."),"paper");
    expect(editorContentProblem(clips)).toBeNull();
    expect(editorContentProblem(clips.map(clip=>({...clip,text:"18+ adult video"})))).toMatch(/sexual/);
  });
  it("checks headings and text before narration truncation", () => {
    expect(scriptProblem("A whale swims. | ocean | pornographic content",4)).toMatch(/sexual/);
    expect(scriptProblem("A".repeat(230)+" p.o.r.n",4)).toMatch(/sexual/);
    expect(scriptProblem("Show 🔞 content",4)).toMatch(/sexual/);
    expect(scriptProblem("Show n\u200bsfw content",4)).toMatch(/sexual/);
    expect(scriptProblem("A whale swims.",4)).toBeNull();
  });
});
