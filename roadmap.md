# Lumquo video studio

- [x] Video studio page: idea, animation style, length, library of finished videos.
- [x] Multi-scene stories: storyboard written from the idea, scenes created one after another, played as one video.
- [x] Limits: Standard 1 video/day up to 1 minute; Premium 2 videos/day up to 8 minutes.
- [x] Restrictions: stylized animation only, no realistic footage, no real people or harmful content.
- [ ] Run one real video through the studio from start to finish (waits on the first save of the background task; one test scene made directly cost about 4.2 credits and took 75 seconds).
- [ ] Owner to confirm limits given the cost per scene.

# Owner exception and chat uploads

- [x] Owner account (genecrausu@gmail.com) confirmed and marked as owner.
- [x] Owner gets unlimited video creation; everyone else keeps their limits.
- [x] Photo and video attachments in chat; free plan 8 photos and 8 videos every 3 days, Premium and owner unlimited.
- [x] Limits tied to device and network; no follow-up work on files once uploads are used up.
- [ ] Owner to check the unlimited view in their own account, and the network part of the limit on the published site (cannot be exercised in the test environment).

# Free editor and code-drawn videos

- [ ] Free video editor in the browser: built and linked from the chat sidebar, but not yet tried in a browser (trim, join, text, music, photos, saving).
- [ ] Drawn animation as the Standard video type: the drawing, narration player and script rules are written (src/lib/animated-video.ts, animated-draw.ts, components/animated-player.tsx; table columns kind and storyboard exist) but not yet connected to the Video studio page or createVideo.
- [ ] People write the script themselves, one scene per line; the chat can write a ready-to-paste script on request.
- [ ] AI video kept for Premium and the owner only.
