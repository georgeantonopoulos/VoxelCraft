# Animals that are believed

What wild animals do that a player would notice within five minutes of watching, held against what ours do.
**Have**, **wrong** and **missing** are said of `features/creatures/wildlife/*.ts` as it was at commit 3216602.
Numbers with a source number come from a page that was read for this; numbers marked (ours) are chosen for the game.
Whether they move cleanly at all (through trunks, over rock, feet on the ground) is measured by `scripts/check-animals.mjs`, not here.

Fixed: no land animal is killed, no gore, no text or bars about any of this, every sound is made by the synthesiser.

## Deer (red and roe)

- **The day.** Fed and lying down by turns, every 2 to 4 hours when left alone; most movement at dawn and dusk [1]. Red deer rest, chewing the cud, for 40 to 60% of their time, sleep in bouts of about half an hour, stand up and stretch about as often [2]. *Missing: ours graze all day on their feet; "rest" at night and in rain is standing.*
- **The group.** Hinds, led by an old one; stags apart for most of the year; about 5 to 7 on open land, fewer in woods [3]. Roe live alone or in small families [4]. *Wrong: one middle point walks and everybody hangs on it; nobody leads.*
- **Watching.** At any moment some heads are up: 10% of the animals in woodland, 36 to 40% in the open, where people pass [5]. *Wrong: ours are all down, or all up at once.*
- **Alarm before flight.** Head up, a stamp of the forefoot, often with a short bark that turns every other head to the danger [3]. Roe bark like a dog and spread the white hair of the rump [6]. Red deer seldom flag with the tail [3]. *Missing: we have the look, and ears; no stamp, no bark, no rump.*
- **Flight.** Mostly a plain run, for cover, or into the open where they can judge the danger [1, 3]; roe go in bounds, over 13 m/s, up to 10 m in one [7]. Small groups are jumpier [3]. A relative that was measured, the white-tailed deer, ran from cars at 69 m in the middle, but anything from 0 to 368 m [8]. *Have: distance, run (9.5 m/s), stop after 6 to 9 s. Wrong: straight away from you for 60 m, never towards cover, all in step.*
- **Weather and wind.** They keep out of cold wind, feed hard before heavy rain or snow, shelter from it, come out into the sun after it [1]. *Have: shelter in rain. Missing: the rest, and that they smell you.*
- **Each other.** Hinds lick and nibble the face, neck and ears of near kin [3]. *Missing.*

## Brown hare

- **The day.** Lies in a form, a dent in the grass; leaves it around sunset, comes back around sunrise; in spring also out by day [9, 10]. *Missing: active at any hour, never lies.*
- **Alarm.** Crouches lower, and only then runs [9]. A fox that comes over open ground is answered by standing up on the hind legs, facing it, until it has passed: 31 of 32 did, on average with the fox 30 m off, none let it closer than 20 m without a reaction; then they go on feeding in the same field [9]. *Missing, both. Ours look up as a group, and run.*
- **Flight.** Up to 20 m/s, zigzag, jinking [11, 9]. *Have: zigzag. Wrong: 11 m/s, a turn at once and on the spot.*
- **Spring.** Bucks chase, does stand up and box them off [12]. *Missing.*

## Wild boar

- **The day.** Out at dawn, dusk and in the night, asleep together by day [13]; more at night where there are people [14]. *Missing: up all day, still at night.*
- **The group.** Sows and young behind an old sow; males alone [13, 14]. *Wrong: no leader. Have: piglets with some sows (`young.ts`).*
- **Feeding.** Snout in the leaves and wet earth, grunting without end; one loud grunt warns all [13]. *Have: head down under trees. Missing: any sound, any turned earth.*
- **Mud.** Wallows often: against heat, flies and parasites [13, 14]. *Missing.*
- **Alarm.** Huffs, mane up [14]; 11 m/s at the most [14]. *Have: the bluff, 7.5 m/s. Missing: huff.*

## Red fox

- **The day.** Hunts before sunrise and late in the evening; captive ones sleep nearly 10 hours [15]. *Missing: hungry by the clock, at any hour, and never asleep.*
- **Pace.** A trot, 1.7 to 3.6 m/s, 14 m/s at the most [15]. *Wrong: walks at 1.5 everywhere.*
- **Mousing.** Creeps, ears up, listens, leaps high and comes down up to 5 m away; most leaps go to the north-east and more of those succeed (73% against 18% in most other directions) [15, 16]. *Have, and good. Missing: the north-east; and it never misses visibly.*
- **Marks.** Lifts a leg at the same spots of its round [15, 17]. *Missing.*
- **People.** A short bark of warning, muffled when near [15]. *Missing.*

## Wolf

- **The group.** Parents and their young; both parents start and lead [18]. *Have: a file on the leader's trail.*
- **Pace.** Trots at 2.2 m/s for hours, 20 m/s in a short burst [19]. *Slightly wrong: 3.2 in file.*
- **Voice.** Mostly in the evening and early morning; each takes another note, so that few sound like many [19, 20]. *Have.*
- **Among themselves.** Low body and ears before a higher one, high body and slow steps the other way; grown ones play: nose pushes, jaw wrestling [20]. *Missing: between walks they only mill about.*

## Small songbirds

- **Feeding.** On the ground in loose flocks outside the breeding season, in trees for caterpillars within it [21]. Birds at the edge of a flock turn their heads more often than those in the middle [22]. *Have: hop, peck. Missing: looking up between pecks, and the edge.*
- **Alarm.** A thin high note for a hawk, a loud "chink" for a dog [21]; they gather and scold a sitting owl until it goes [23]. *Have: they rise one after another, others hear of it. Missing: a call before it, scolding.*

## Trout

- **Station.** Holds one place with its head to the current, in slow water (0.08 to 0.15 m/s) beside fast (0.6 m/s), behind a stone, under a bank; slips a hand's breadth to a foot to the side for food and comes back [24, 25]. *Wrong: ours cruise as a school, without regard to the current.*
- **The day.** Most active at dawn, dusk and in the night, when most food drifts by [26]. *Missing.*
- **Fright.** Off when it sees you first; calm water makes it warier than rough [25]. *Have: darts from 4.5 m. Missing: hiding under bank or weed, and coming back to its place.*

## Fifteen changes, best first

By how much a player sees of it for the work. "Data" is the least that has to be added. All timings are (ours), within what is said above.

**Had** (26 Dec 2026): those marked [had]. What each kind does and how often stands in one table, `WAYS` in `src/features/creatures/wildlife/ways.ts`; a kind without an entry fails `ways.test.ts`. The numbers there have been tuned by eye and are the ones that hold where they differ from the text below: a flight nobody follows ends sooner, so that the look back is still in sight; a hare sees about every other fox in time. Still weak: small birds on the ground are hardly seen in long grass beyond 10 m. To come: 10, 11, 12 and 15.

1. [had] **Heads go up one at a time.** *Deer, boar, hare; state `graze`.* Each has its own watch: down 6 to 16 s, up 2 to 5 s; in woods (cover above 0.5) half as often. No new watch begins while more than 40% are up. In a group of one: down 4 to 9 s. Mouth full: chewing for the first second. *Data:* `Agent.watch` (seconds left, negative = head up); `species.ts` plays `look` for it.
2. [had] **Alarm goes through the group.** *All herds.* Whoever is nearest or has its head up notices first; every other `0.15 to 0.6 s + distance / 20 m/s` later, and turns to where the first one looks before looking for itself. The same delay for running. *Data:* `Agent.lag`, and `Group.source { x, z }`.
3. [had] **Stop and look back.** *Deer, hare.* Flight ends by slowing over 1.2 s, turning side on (70 to 110 degrees to you), and looking for 3 to 6 s. Still nearer than `calmDist`: on again, at a trot (3.5 m/s), at most three times. Then graze, the first 20 s with watches twice as often. *Data:* state `lookBack`, `Group.runs`.
4. [had] **Flight has a goal.** *Deer: cover; hare: open grass; boar: thicket; fox: along the edge of the wood.* Take 8 directions within 100 degrees of straight away, 25 and 45 m out; worth = 2 x cover + how far from you + 0.5 x downhill; nothing over water or a slope above 0.7. Choose once, again only when blocked. *Data:* none (`world.cover` is there).
5. [had] **A leader, and others that follow late.** *Deer, boar.* `members[0]` sets off alone after looking 1 to 2 s the way it will go; each next one starts 1 to 4 s after the one before it, ends its bite first, keeps 1.5 to 4 m apart in a loose file, and grazes at once where it stops. *Data:* `Agent.wait`; `onTrail` of `pack.ts` serves.
6. [had] **Lie down.** *Deer, hare, wolf, fox, boar.* State `lie`: deer after 90 to 150 s of grazing, for 60 to 120 s, seven tenths of them, never all, facing apart, jaw going (one stroke a second, a swallow every 40 to 60 s). Getting up takes 1.5 s, hind legs first, then a stretch. Alarm distance x 0.7 while lying. Rain and night use it under trees. *Data:* `Agent.down` 0..1; one pose or clip for each body.
7. [had] **The hare lies low, then bursts.** Walker nearer than 13 m: flat, ears back, still, in place of `alert`. Leaves at 3 to 5 m (at 6.5 if you run), from a stand to 14 m/s in 0.5 s. By day four out of five start in a form in long grass. *Data:* state `press`; `Agent.down` of 6.
8. [had] **The hare stands up before a fox.** Fox between 20 and 45 m, not at a run: on the hind legs, facing it, until it is past 50 m; under 20 m it moves off 10 to 15 m at 4 m/s; a fox at a run: flight, as now. A fox that has been seen gives up within 3 s. *Data:* state `stand`, a pose; the fox reads `Group.state` of its prey.
9. [had] **Stamp and bark.** *Deer in `alert`, you between 14 and 24 m and moving.* The first to see you stamps a forefoot 1 to 3 times, 1.5 to 3 s apart; one time in three a bark of 0.2 s, 500 Hz falling to 300, rough; again every 4 to 8 s while they run. The boar gives one loud huff before the bluff. *Data:* `Agent.stamp` (seconds into it); `world.voice('bark' | 'huff')`.
10. [had] **Dawn and dusk.** One table by kind: how awake at dawn, day, dusk, night: deer 1, 0.4, 1, 0.5; hare 0.8, 0.15, 1, 1; boar 0.8, 0.1, 1, 0.9; fox 1, 0.2, 1, 0.8; trout 1, 0.4, 1, 0.7; birds 1, 0.7, 0.8, 0. It multiplies the share that lies (6) and the chance to be met. *Data:* `AWAKE` in `hours.ts`; `conditions` needs which side of noon the sun is on.
11. [had] **Wind carries your scent.** You upwind (within 35 degrees) and nearer than 40 m: nose up, facing you, after 2 to 5 s; at 28 m they go, at a walk, without having seen you. Downwind: alert and flight distances x 0.7. Standing still counts x 0.6, crouched x 0.7. *Data:* `PlayerInfo.wind { x, z }` from `wind.ts`.
12. [had] **Trout hold their place.** One to three to a pool; each has a station: by weed or bank, current 0.1 to 0.4. Head to the current, 5 cm of drift to either side; every 4 to 12 s a slip of 0.1 to 0.4 m sideways and back in 1 s; at dusk two in three of these at the surface, with a ring. Fright: 5 m/s to the nearest weed or deep water, still for 40 to 90 s, then back to the same place. *Data:* `Agent.home { x, y, z }`; `world.current(x, z)` (`waterFlow.ts`).
13. [had] **Small birds look up, edge first.** Peck 0.5 to 1.5 s, head up 0.4 to 1 s with a turn of the head each 0.3 s; at the edge of the flock half as long down. One thin note (7.5 kHz, 0.3 s) from the first that sees you, 0.2 s before the rest go; they fly to a tree, not into the air. *Data:* the watch of 1; `world.voice('seep')`.
14. [had] **Small habits.** A table for each kind; something of it every 15 to 40 s to an animal at ease: scratch the ear with a hind foot (deer, fox, hare, 2 s), shake (all, 0.8 s, always after rain or water), lick a neighbour's neck (hinds within 2 m, 4 to 8 s), wash the face with both paws (hare, 5 s), rub on a trunk (boar, 5 s), yawn and stretch (fox, wolf, after lying), wolves nose to nose with the lower one low (3 s). *Data:* `Agent.habit { what, t }`, the table, bone turns on top of the clip (as `attend` does).
15. [had, but for the north-east] **The fox has a round.** Trots at 2.4 m/s along edges (cover between 0.2 and 0.6) in legs of 20 to 40 m, stops for 1 to 2 s at half of the ends to sniff and mark, passes the same six points again. Two of three leaps after mice miss: it noses about for 2 s and looks up. Leaps to the north-east (within 30 degrees) hit. *Data:* `Group.round` (six points from the seed).

Later, for more work: wallows and turned earth under oaks, boxing hares in spring, wolves that play, birds that scold an owl.

**Not found in a source that could be opened:** how long one look of a deer lasts in seconds, at how many metres roe or boar run from a walker, how a fox's day is divided, how far trout flee. The figures in 1, 3, 7, 11 and 12 are therefore for the eye, and are to be tuned by it.

## Read for this

1. Deer Initiative 2008, guide to deer behaviour: https://thedeerinitiative.co.uk/wp-content/uploads/2024/07/deer-behaviour.pdf
2. Wildlife Online, *Red deer activity*: https://www.wildlifeonline.me.uk/animals/article/red-deer-activity
3. Wildlife Online, *Red deer behaviour and social structure*: https://www.wildlifeonline.me.uk/animals/article/red-deer-behaviour-social-structure
4. British Deer Society, *Roe deer* (leaflet): https://bds.org.uk/wp-content/uploads/2024/07/Roe_Leaflet_web.pdf
5. Jayakody, Sibbald, Gordon, Lambin 2008, *Red deer vigilance behaviour differs with habitat and type of human disturbance*, Wildlife Biology 14: https://researchonline.jcu.edu.au/42540/1/42540%20Jayakody%20et%20al%202008.pdf
6. https://en.wikipedia.org/wiki/Roe_deer
7. Sussex Wildlife Trust, *Roe deer*: https://sussexwildlifetrust.org.uk/news/species-of-the-day-roe-deer
8. A study of white-tailed deer that run from vehicles, Ohio: https://pmc.ncbi.nlm.nih.gov/articles/PMC4198184
9. Holley 1992, *Studies on the biology of the brown hare* (thesis, Durham): https://etheses.durham.ac.uk/id/eprint/6135/1/6135_3489.PDF
10. https://en.wikipedia.org/wiki/European_hare
11. The Wildlife Trusts, *Brown hare*: https://www.wildlifetrusts.org/node/44
12. Woodland Trust, *Why do hares box?*: https://www.woodlandtrust.org.uk/blog/2019/03/why-do-hares-box
13. Better Planet Education, *Wild boar habits*: https://betterplaneteducation.org.uk/factsheets/boar-wild-wild-boar-habits
14. https://en.wikipedia.org/wiki/Wild_boar
15. https://en.wikipedia.org/wiki/Red_fox
16. National Geographic on Cerveny and others 2011: https://www.nationalgeographic.com/science/article/foxes-use-the-earths-magnetic-field-as-a-targeting-system
17. Wildlife Online, *Red fox behaviour: communication*: https://wildlifeonline.me.uk/animals/article/red-fox-behaviour-communication
18. Mech 2000, *Leadership in wolf packs* (abstract): https://www.usgs.gov/publications/leadership-wolf-canis-lupus-packs
19. US National Park Service, *Life of a wolf*: https://www.nps.gov/articles/life-of-a-wolf.htm
20. https://en.wikipedia.org/wiki/Wolf_communication
21. https://en.wikipedia.org/wiki/Common_chaffinch
22. Fernandez-Juricic and others 2011, *Making heads turn* (cowbirds), Animal Behaviour 82: https://estebanfj.bio.purdue.edu/papers/AB%2082.pdf
23. https://en.wikipedia.org/wiki/Mobbing_(animal_behavior)
24. *How trout feed*: https://bluequillangler.com/pages/how-trout-feed
25. MidCurrent, *Reading the water*: https://midcurrent.com/?p=3704
26. University of Liege 2000, *Drift of macroinvertebrates and the activity of brown trout*, Journal of Fish Biology 56: https://orbi.uliege.be/bitstream/2268/5854/1/JFB2000-drift.Pdf
