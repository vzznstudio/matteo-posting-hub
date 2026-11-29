# Matteo's Posting Hub: feature roadmap

100 features a client-friendly posting panel should have. `[x]` = shipped, `[ ]` = not built yet.
Stack stays Next.js (React) + Prisma/Postgres; it is already a React app.

## Accounts & setup (1–15)
- [x] 1. Pull Instagram / Facebook Page / YouTube channels from Postiz
- [x] 2. Pull TikTok accounts from Postforme with the real @handle
- [x] 3. Refresh button; accounts gone from the providers are removed (kept if a scheduled post uses them)
- [x] 4. Delete "Reconnect needed" accounts
- [x] 5. Groups of accounts (one account per group)
- [x] 6. Folders of groups
- [x] 7. Collapsible, compact Setup page for iPad / phone
- [x] 8. Profile link per account: auto, fetched, or custom (popup editor)
- [x] 9. Setup links page with Fetch all
- [x] 10. Green dot on accounts already in a group
- [x] 11. Accounts listed by platform
- [ ] 12. Rename an account locally (nickname)
- [ ] 13. Account health check (token expiry warning before posting fails)
- [ ] 14. Group colour / emoji label
- [ ] 15. Search / filter accounts and groups

## Create (16–45)
- [x] 16. Reel or Carousel chosen first
- [x] 17. Pick several groups at once (one post per group)
- [x] 18. Lock selection against mistaps
- [x] 19. Arrange group order and Create visibility
- [x] 20. Upload with progress, streamed (no size cut-off)
- [x] 21. Pick from gallery
- [x] 22. Drag to reorder carousel slides
- [x] 23. MP4s inside carousels
- [x] 24. Per-platform compatibility checks (formats, counts)
- [x] 25. Per-channel on/off toggles
- [x] 26. Instagram phone preview (iPhone frame + full screen), reel 9:16 with sound, carousel stepper
- [x] 27. Instagram music for reels
- [x] 28. Music volume % and original sound volume %
- [x] 29. Video editor: trim, split, delete, reorder pieces, undo; saves a copy (Create + Gallery)
- [x] 30. Original sound gain 0–200 % baked into the clip
- [x] 31. Clip length shown on thumbnails
- [x] 32. YouTube title field
- [x] 33. Draft kept on the device until posted; Clear all
- [x] 34. Instagram 30-hashtag warning
- [x] 35. Schedule / Post now / Save draft
- [ ] 36. Per-platform caption overrides
- [ ] 37. Saved captions / hashtag sets
- [ ] 38. Emoji picker
- [ ] 39. Cover / thumbnail frame picker for reels
- [ ] 40. Crop / reframe to 9:16, 4:5, 1:1
- [ ] 41. Image filters / brightness
- [ ] 42. Instagram first comment
- [ ] 43. Collaborators / user tags
- [ ] 44. Location tag
- [ ] 45. TikTok privacy / duet / stitch options per post

## Queue & scheduling (46–65)
- [x] 46. Queue list with drag to swap time slots
- [x] 47. Pause / resume a post everywhere
- [x] 48. Edit time; change propagates to every platform
- [x] 49. Per-target toggles inside a post
- [x] 50. Post now from the queue
- [x] 51. Delete from hub + every platform
- [x] 52. Status sync every 5 minutes; Check status button
- [x] 53. Filter by group
- [x] 54. Duplicate a post into Create
- [ ] 55. Calendar (month / week) view
- [ ] 56. Drag on the calendar to reschedule
- [ ] 57. Posting time slots per group (auto-fill next free slot)
- [ ] 58. Best-time suggestions
- [ ] 59. Recurring / evergreen reposts
- [ ] 60. Bulk select: pause, delete, shift times
- [ ] 61. Retry failed targets only
- [ ] 62. Published post links + thumbnails in history
- [ ] 63. Edit caption / media of a scheduled post
- [ ] 64. CSV bulk import
- [ ] 65. Timezone switcher per view

## Gallery & media (66–78)
- [x] 66. Library + recycle bin
- [x] 67. Auto-trash after N days, purge after M days (Settings)
- [x] 68. Media in use by scheduled posts is never purged
- [x] 69. Lightbox viewer
- [x] 70. Live update after upload
- [x] 71. Flag videos cut off by the old 10 MB bug
- [ ] 72. Folders / tags for media
- [ ] 73. Search by file name
- [ ] 74. Show where a file was used
- [ ] 75. Bulk upload from the gallery page with drop zone
- [ ] 76. Server-side thumbnails for fast grids
- [ ] 77. Storage usage meter
- [ ] 78. Import from a URL (Drive / Dropbox link)

## Platform & reliability (79–90)
- [x] 79. Password login, signed session cookie
- [x] 80. Postgres for everything, migrations on boot
- [x] 81. Docker / Easypanel deploy, ffmpeg included
- [x] 82. Mobile tab bar, iPad sidebar
- [x] 83. Friendly errors (expired tokens, reconnect)
- [ ] 84. Failure notifications (email / Telegram)
- [ ] 85. Activity log (who changed what)
- [ ] 86. Multiple users / roles (client vs admin)
- [ ] 87. Daily DB + uploads backup
- [ ] 88. Background job queue for long video edits
- [ ] 89. PWA install (home-screen app, offline shell)
- [ ] 90. Health page (Postiz / Postforme / DB status)

## Insights & polish (91–100)
- [ ] 91. Per-post analytics (views, likes) from the providers
- [ ] 92. Per-group performance dashboard
- [ ] 93. Weekly summary
- [ ] 94. Light theme
- [ ] 95. Keyboard shortcuts on desktop
- [ ] 96. Undo for delete / trash
- [ ] 97. Onboarding tour for the client
- [ ] 98. Multi-language UI (Italian)
- [ ] 99. AI caption / hashtag suggestions
- [ ] 100. Approval flow (client approves before posting)
