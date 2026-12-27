# Changelog

## 1.0.3

- Fixed: crowds, streams, taverns and other noise counted as music when neither their file nor their playlist said what they were (Ivan Duch's *Market*, many of Baileywiki's sounds), so the director could pick them. Sounder now goes by what it heard: they are ambience, and very short ones are effects. Tracks have to be analyzed for this.
- Fixed: files spelled "ambiance" are ambience too.

## 1.0.2

- Fixed: starting a soundscape while the tension dial is turned no longer plays the soundscape's own music over it. The soundscape brings its ambience and the dial picks the music; slide back to *By scene* to hear the soundscape's own.

## 1.0.1

- Fixed: the sidebar jumped to the Playlists tab when the tension dial, the director or you played a compendium track for the first time. Sounder still copies its playlist into the world, but leaves the sidebar where it is.

## 1.0.0

- New: a tension dial in the mini player, from calm to dread. Turn it and the music blends into something that fits both the scene and how tense you want it; what follows stays at that level. It goes by each track's moods and how intense it was heard to sound (Syrinscape's by moods only). In a fight it sets how hard the fight's music hits, from light to epic, and the fight's own stages wait. All the way left, the music goes back to what suits the scene (or the fight), or to the combat playlist or soundscape you set up; it goes back there when you activate another scene or a fight starts or ends. Macros can turn it with `tension(0)` to `tension(5)`. Setting: Tension dial.

## 0.2.1

- Removed: Import from Playlist Plus. It read soundscapes that the public Playlist Plus doesn't have. Soundscapes and journal links it already brought over keep working.

## 0.2.0

- New: DJ transitions. When one music track takes over from another, the old one is muffled as it leaves while the new one opens up. When a fight starts or reaches its next stage, the old track cuts into a fading echo and the new one comes in fast. Works for playlist music with a fade of at least a second; Syrinscape keeps its own fades. Setting: DJ transitions.
- New: the director prefers a next track with a similar tempo, as it already did with the key. Setting: Match the tempo.
- Fights have more variety: each stage goes through 12 tracks before one comes round again. It used to go back and forth between about three. What you played before now only breaks ties in a fight, so the boss and the turning point get music of their own.
- New: creature sounds play about equally loud, whichever pack they come from: the ones you fire from the mini player and the ones the director adds to a soundscape. Syrinscape's audio can't be measured from Foundry, so its sounds keep their level; match them with the Syrinscape effects slider. Setting: Even out creature sounds.
- After Stop all, the player keeps showing the track you stopped, ready to play again; if the director had picked it, the director goes on choosing what follows. It used to switch to any older track that was still paused, which looked as if the music had changed. An old paused track also no longer hides Syrinscape's music.
- Stopping the music during a fight keeps it stopped. The next stage of the fight started it again.
- Once you play the director's suggestion, or it starts music itself, the suggestion goes away until the scene changes, a fight starts or ends, or the music stops. To see another, press the shuffle button in the main window, or skip the track. Setting: Quiet once a suggestion plays.
- The director's suggestion no longer offers what you already used. Music played lately comes back only when nothing else fits. Ambience that's playing isn't offered again: while it fits the scene, the suggestion is only new music and Play leaves the ambience alone; the shuffle button still steps to other ambience.
- Hydras (and behirs and linnorms) also get dragon and wyvern sounds: hardly any sound set names them, so a Hydra found one Syrinscape roar and nothing else. Among creature sounds that fit equally well, your own files now come before Syrinscape, and different sources take turns.
- Every icon button shows what it does when you point at it; pause, skip, stop and close had no tooltip. In the mini player, point anywhere on the line under the track name to see why it plays and its full playlist name.

## 0.1.24

- New: the deck says why the music plays: you picked it, the director did (with the scene's tags it matched), a fight started, a soundscape brought it, or its playlist moved on. In the mini player, point at the small icon before the playlist's name. Setting: Show why music plays.
- New: a Never suggest this button beside the director's suggestion. It keeps a sound out of the director's picks, on this scene or everywhere. Never suggest in the window's menu lists what is left out and lets it back in. Setting: Never suggest this.
- New: Find broken sounds, in the window's menu, lists the files your playlists and soundscapes use that are gone, and opens the playlist or soundscape that uses each. Setting: Broken sound finder.
- Soundscape layers get the same treatment as playlist tracks: loud ones are turned down, and silence at the ends is skipped, so loops no longer have a gap. Previews of music and ambience do the same. This follows the settings Even out track volume and Skip silence at start and end, and works on files Sounder has listened to.
- Sounder's settings are sorted into folding groups on the settings page.
- Easier to read: no text is smaller than 11 pixels, faint text has more contrast, and every icon button and slider has a name for screen readers.
- Fight music the director picks moves on to another track when one ends. Music packs often ship every track set to repeat, so when a fight started from silence its first track played over and over. The same goes for the director's other music. The loop button still keeps a track going.
- Fight music starts whichever GM begins the fight. With two GMs online it only started when the main one (Foundry's active GM) pressed Begin Combat.
- After a fight, the director goes on choosing what follows the music it had picked. That music came back but then followed its own playlist, which could be any genre. The same goes after a reload, when another GM pressed Play, and for tracks from compendiums and sound folders.
- Stopping the ambience right after moving a volume slider keeps it stopped. The slider's delayed save could bring it back.
- Losing the connection while Sounder listens to your tracks no longer marks them as unreadable. It waits for the server and carries on. Tracks marked before are tried once more.
- With two GMs online, their browsers no longer undo each other's loop choice: the latest press of the loop button counts for both.

## 0.1.23

- Songs no longer show up as creature sounds. A song in a soundboard playlist is filed as an effect, so "Fey Dreams" was offered as the sound of a fey creature. Sounds of 30 seconds or longer are now left out of creature sounds and of the spot effects Sounder suggests. This goes by the length Sounder measures when it listens to your files, so a file it hasn't listened to yet can still turn up.

## 0.1.22

- Changing *Keep to the game's genre* updates the director's suggestion right away. The mini player kept showing the old one, so *Play* could still start a sci-fi track after you picked fantasy.
- *Next* on music the director picked plays the director's next pick, not the next track in that track's playlist, which could be any genre.
- Tabletop RPG Music tracks use the composer's own settings (fantasy, science fiction, cyberpunk, modern) for the genre. A track made for several fits each of them, but a name like "Galactic Valor" still counts as sci-fi.
- During a fight, the mini player lists sounds only for the creatures in initiative, not for everyone on the scene (setting: *Only creatures in the fight*).

## 0.1.21

- Sounder never plays a track louder than you set it. *Even out track volume* used to turn quiet music and ambience up, to as much as double. It went by a track's average loudness, so a storm of soft rain with sudden thunder counted as quiet and its thunder came out far too loud. It now only turns loud tracks down.

## 0.1.20

- The director keeps to your game's genre. Music and ambience whose names point to another genre stay out of its picks: a starship or laser track in a fantasy game, a dragon or wizard track in a sci-fi one, a police-car track in either. Tracks whose names don't say stay in, and sound effects always do. The genre is guessed from the game system (PF2e and D&D are fantasy, Starfinder and Cyberpunk are sci-fi, Call of Cthulhu is modern), or set by hand (setting: *Keep to the game's genre*, which can also be turned off). Syrinscape sounds use Syrinscape's own fantasy and sci-fi sections.
- Ivan Duch's music packs: Sounder reads the composer's own tags for every track (moods, places, what's happening, themes), so the director can pick his music by more than its names. His factions (vampires, orcs, fae…) and music styles (orchestral, piano…) become search words in the library, and his sci-fi tracks count as sci-fi for the genre setting. A track listed for many places at once isn't tagged with all of them, so it doesn't turn up in every scene (setting: *Ivan Duch's tags*).

## 0.1.19

- Fight music doesn't fall silent any more. When a fight track the director picked ends, it plays the next fight track for how the fight stands (setting: *The director keeps the music going*). This covers music from the director's suggestion, from combat start and from a fight getting harder. A combat playlist or soundscape you set up still carries the fight's music itself.
- The director's suggestion skips music that's already playing, so after you press Play it offers another track instead of the one you hear.

## 0.1.18

- Turning loop on for a playing track works again: before, the track could still stop at its end instead of starting over. It happened with tracks that have silence at the end, which Sounder skips (*Skip silence at start and end*).

## 0.1.17

- Loop no longer turns itself back on between tracks, even if you never pressed the loop button (or after a reload). When a track ends without looping, the next one starts with loop off too, even if its pack ships it set to repeat. Sounder never turns loop on unless you press the button.
- The director's music alternatives no longer list the same track name twice (when a pack has two files with one name). Each name shows once, and never the name of the suggested track itself.

## 0.1.16

- The director no longer keeps suggesting chants as ambience. Voices (chants, prayers, whispers) are only suggested in temple scenes, and a single character's quoted line ('"Lorghoth the decayer" chant') never is. You can still play them yourself.
- Ties between equally fitting ambience now go to your own playlists before Syrinscape. Names starting with a quote mark no longer sort first.
- "Show less" on the director card works again: it collapses the card even when there's a strong suggestion, and the card stays how you left it.

## 0.1.15

- Loop stays the way you set it: once you press the loop button, the next tracks follow your choice. Before, turning loop off didn't stick when the next track came from a pack that ships its tracks set to repeat.

## 0.1.14

- Install link fixed: the manifest link now points to a file in the repo (latest/module.json), because GitHub's "latest release" link skips prereleases and returned nothing. If you installed before, reinstall once with https://raw.githubusercontent.com/roileaf/sounder/main/latest/module.json to keep getting updates.
- Preview a suggestion: a headphones button beside the director's Play plays its music and ambience together, only for you, before the table hears them. The shuffle moves the preview to the next suggestion; Play stops it. Setting: "Preview suggestions".
- Another suggestion: a shuffle button beside the director's Play (and in the mini player) steps to its next suggestion for the scene, another track and ambience, and wraps back to the best. Autopilot still plays the best. Setting: "Another suggestion button".
- Loop button beside skip in the music card and the mini player: the playing track plays again from the start instead of moving on (Foundry's own repeat), and the director leaves it alone. Setting: "Loop button".

## 0.1.13

- The library flows into two or more columns when the Sounder window is wide; a narrow window stays one column. Setting: "Library in columns".
- The sources menu stays inside the window instead of running off its side.
- Pick several sources at once: the sources menu has a tick box for each, a search box at the top (Enter ticks the first match), and stays open while you pick.
- Clear is a small round button, so the filter row stays on one line.
- New tag words: chants, monks and prayers are temple sounds; gardens are calm.

## 0.1.12

- The sources menu lists modules whose tracks you imported into your own playlists (the MGS ambience packs, for one): a track from a module's folder counts under that module too.

## 0.1.11

- The sources menu lists every source in the library, with counts: your playlists, Syrinscape, MGS, dScryb, and each module by name (from its compendiums or its folder) or sound folder. It shows whenever there's more than one.

## 0.1.10

- Music modules you installed but didn't enable in this world still join the library: Foundry hides their playlist compendiums, so Sounder lists the files in their folders (music unless the folder says effects). Tabletop RPG Music packs get their titles and tags this way too. Setting: "Music modules that are off".
- Files listed from folders get readable names: "bw_nihon_combat_music_loop_01" is now "Nihon Combat Music 01". A folder that only holds files ("audio-loops", "sounds") no longer replaces the file's own name. Music Sounder adds to its own playlist gets the same name.

## 0.1.9

- Tabletop RPG Music: tracks from its packs (Patreon, Marketplace, the free module), in playlists or compendiums, get the composer's own tags (setting, type, timbre, scene, mood) from the Filter & Importer module's data, so the director matches them better. Setting: "Tabletop RPG Music tags".

## 0.1.8

- The director keeps the music going: when music it picked ends, it plays the next best fit for the scene, skipping what was heard lately, instead of the next track in that playlist. Music you start yourself still follows its playlist. Setting: "The director keeps the music going".

## 0.1.7

- A mood's sound stopped at 0 stays listed after a reload, so it can be raised again (each browser remembers the sounds of its last 10 moods). Starting the mood again plays them all.
- A ring beside each of a mood's sounds runs round from one sample to the next, as in Syrinscape (needs Syrinscape playing inside Foundry). Setting: "Sample rings on a mood's sounds".
- Sample rings also follow a Syrinscape player started by another module (Syrinscape Control).
- Each of a mood's sounds has its own pause and play button (with *Pause buttons on layers*); play brings it back at its level.

## 0.1.6

- A mood's sound set to 0 stops in Syrinscape and shows as not playing; raising it plays it again.
- A mood sound lights up or dims as soon as its slider moves, and one just started isn't dimmed while Syrinscape catches up.

## 0.1.5

- A mood's sound list folds away: the count and arrow beside the mood's name open or close it (closed at first, remembered per browser).
- A mood's list keeps every sound the mood has played, its one-shots too, and lights up the ones playing now (checked every 5 seconds while the list is open). The mood slider reaches the quiet ones as well.
- Fix: fight music played during a scene's fights is no longer suggested for that scene when nobody is fighting (and calm music played there doesn't count toward its fights).

## 0.1.4

- The mini player shows ambience from a scene's own playlist (and looping or ambience-tagged tracks) in its Ambience block, with volumes, instead of under "Also playing from playlists". Its stop button stops them too. Setting: "Playlist ambience in the mini player".
- Syrinscape moods get a volume slider in the mini player and the deck. It scales every sound of the mood from its own level, so the mood keeps its mix.
- Ambience layers can be paused: a pause button next to the × in the mini player and the mixer. A paused layer stays listed, dimmed, and play brings it back at its level. Syrinscape moods and loops are stopped and started over (Syrinscape has no pause). Setting: "Pause buttons on layers".
- A playing Syrinscape mood lists its sounds under it in the mini player and the mixer, each with its own volume; the mood slider scales them from those levels. Setting: "Show a Syrinscape mood's sounds".

## 0.1.3

- Pre-analysed music packs also match copies: a pack file copied, moved or renamed into your own folders is recognised by its size and first 64 KB (one small download, no decoding) and gets the shipped analysis too.

## 0.1.2

- Track analyzer: a sortable Source column shows where each file comes from (the module that ships it, or your own files); search covers it too.
- Pre-analysed music packs: Sounder ships the track analysis of about 1,200 files from popular packs (Ivan Duch, Michael Ghelfi Studios ambiences and combat music, the Kingmaker adventure's music, SoundFx Library). A matching file (same path and size) is tagged at once instead of listened to.

## 0.1.1

- Playlist compendiums (Ivan Duch, Michael Ghelfi and other music modules) really join the library now: Foundry's index left out each track's file, so every compendium track was skipped.

## 0.1.0

First public version (prerelease).

- Sound director: indexes and tags every playlist track, reads the scene (name, folders, background, playlist, darkness, weather, combat) and suggests music and ambience. Off, Suggest and Autopilot modes. It learns what you play on each scene.
- Deck with a Music slot and an Ambience slot, a live mixer, and "Fade out everything".
- One library for all your sounds, ordered by fit to the scene, with kind and tag filters, search, preview and favourites.
- Effects pad with one-shot sounds that fit the scene.
- True crossfade when music changes or a track ends.
- Soundscapes with looping layers, random spot effects placed left and right, music, and Syrinscape moods and elements. Save the live mix as a soundscape in one click.
- Soundscapes follow linked scenes; combat audio takes over during combat and hands back afterwards.
- Syrinscape Online support through Syrinscape's own API, with no other module needed. Moods and elements appear in the library and the director, a deck strip shows what is playing, and an optional in-Foundry player uses Syrinscape's official web player.
- "Now playing" card for everyone, with a per-device opt-out.
- Macro API at `game.modules.get("sounder").api`.

### Since the first build

- Creature sounds about 100× faster: a word index built once per library, so selecting tokens no longer stalls the canvas for a tenth of a second on a 30,000-sound library.
- Track analyzer: "Listen to the rest" works again. The window counted effects from sound folders that the listener skips on purpose, so it offered files the listener never took; both now count the same files, and the button also works with background listening turned off.
- Play, pause, next, stop and close buttons no longer show tooltips; screen readers still get their names.
- Mini player: the empty effects row reads "No effects" instead of a cut-off label.
- Works with other sound modules, each with its own setting (all on by default):
  - Playlist compendiums of content modules (Michael Ghelfi Studios, Baileywiki and others) join the library without importing; a music track's playlist is imported once, the first time it plays.
  - MGS Toolbox: your MGS effects become library effects, spot effects and creature sounds, played for everyone by MGS Toolbox; MGS tracks get the catalogue's keywords and moods as tags.
  - Sound folders: Soundbrett, PF2e Creature Sounds (2,800+ creature takes), SoundFx Library and Moulinette downloads, plus any folders you list. Takes are named for their creature ("Rat Attack", "Owlbear Death") so they match the creatures on your scene.
  - Monk's Sound Enhancements: a selected actor's own sound leads its Creatures here row.
  - dScryb module: the dScryb music, ambience and effects your account owns join the library (director, soundscapes, creature sounds), streamed from dScryb to every player. Sounder's music stops dScryb's; a load-time reminder when both modules would switch combat music. A spot effect can also name a dScryb effect (`dscryb:Sword Clash`).
- Mini player: Creatures here lists every creature on the scene when nothing is selected; those without a sound share one "No sounds yet" line that opens Creature sounds. Hidden creatures are listed for the GM too, marked with a crossed-out eye; the director's soundscapes still leave them out.
- The paw button that opens Creature sounds is on the director line on every scene, and the mini player's "No sound matches yet" opens it too.
- Creature sounds: a family link like undead brings general sounds, not another member's voice (a Bog Mummy no longer gets "Vampire Taunt"); skeletal creatures count as skeletons.
- Creature sounds: a sound that names another creature is that creature's (a Shadow, undead, no longer gets "Undead Dragon Roar"; a Dracolich still does).
- Creature sounds: wings, flybys and buzzing go only to creatures that fly, and crawlers (centipedes, scorpions, beetles, ants) are no longer "insects" with flying-insect sounds.
- Creature sounds: a creature's own name beats the noises it's known for (a Wolf's howl before a lemur's), and a trait the name repeats (Kobold Warrior, kobold) leads its other traits.
- Mini player: a Creatures here row with sounds for the creatures on the scene, narrowed to the selected token's creature. Listen first (only you hear it), then play it for everyone.
- The director builds soundscapes: one per biome ("Forest · Night"), with music, ambience, spot effects for the place and for the creatures on the scene. Build button in the director panel and the mini player; Autopilot builds and plays it by itself, and reuses it next time.
- Creature sounds from your playlists and Syrinscape, matched by each creature's traits (first) and name, in any game system. Hidden tokens are left out; creatures placed or revealed mid-session join the playing soundscape.
- New Creature sounds window: what each creature on the scene would sound like, and an editable table linking your system's traits to how sounds are named (Syrinscape uses D&D names).
- Outside combat, the director avoids loud, busy music for quiet scenes, by how each track was heard to sound.
- New world settings, all on by default: Director builds soundscapes, Creature sounds, Music fits the moment.
- Soundscape editor: drag sounds from the Sounder library or soundboard (or Foundry's playlist sidebar) onto a spot effect, a layer, Add spot effect, Add layer or Music.
- While a soundscape editor is open, library sounds and soundboard pads get a + that adds them to it: effects as spot effects, ambience as layers, music as its track.
- Mood tags: festive is heard in the audio (bright, a lilting dance beat, a small band's narrow range) and is never also combat or tension; tavern dances no longer read as fights.
- Track analyzer: the correction dialog offers all ten moods, including mystery and travel, which come only from names.
- Even volume: music and ambience play at the library's usual loudness, by how loud Sounder heard them.
- Skip silence: music and ambience start where the sound begins, end where it stops, and loop without dead air.
- No music in ambience: ambience files with music in them are marked in the analyzer and library, and the director leaves them out.
- Combat music from its peak: the director starts a slow-building combat track where it reaches full strength (switch in the track analyzer).
- Long mixes are heard in pieces from across the whole file; a mix's beat comes from its busiest pieces.
- Track analyzer: click a track's scale, key or mood tags to correct them; corrections always win and are shared.
- Track analyzer: "More like this" lists the tracks that sound most alike.
- Track analyzer: length tooltips show trimmed silence and where a track peaks; energy tooltips show the level change.
- Tracks are measured again once (analysis version 7).
- Mood tags: "dark" needs more than a minor key: a dull, low sound and no lilting dance beat, and never on tracks named tavern, town or peaceful. About 40% fewer dark tracks.
- Track analyzer: a Scale column with the mode of each track (Ionian, Dorian, Phrygian, Lydian, Mixolydian, Aeolian, Locrian, harmonic minor); hover it for what the mode sounds like. Tracks are measured again once.
- Track analyzer: when paused, the count covers the whole library, like while listening.
- Mini player has no title bar, like a clock widget: drag it by any empty spot, close it with the × in its bottom row.
- Wiki with a guide and screenshots for every feature: https://github.com/roileaf/sounder/wiki
- Sounder listens to your tracks: tempo, energy, brightness, major or minor and length are measured once in the GM's browser (off the main thread) and shared in `Data/sounder-data`. Music earns mood tags by how it sounds (never against its name) and a musical key: the director prefers the next track in the same or a neighbouring key. Real lengths keep long loops out of spot effects. Syrinscape audio can't be read, so its music keeps name-based tags. New setting to turn it off.
- Track analyzer window, opened from the Sounder window's header: progress, pause, redo, mood filters, sortable tempo/energy/mode columns and previews.
- Combat music: a lone foe nearly beaten now turns the fight to heroic music, and the director keeps following a fight after a reload.
- Hebrew scene and soundscape names are understood by the director (מנהרה, מערה, חורבות, יער…); time of day alone no longer picks an ambience.
- Syrinscape music always goes to the music slot, never the ambience layers.
- Mini player lists playlist tracks playing outside Sounder, with volume and stop.
- Cut-off names show their full text as a tooltip, only when cut off (no more browser title tooltips).
- Soundscape layers can be removed for the moment from the deck and mini player; the saved soundscape keeps them.
- Mini player: 262px wide (fits under a clock widget), and shows each ambience layer with its volume.
- Soundscapes tidied once on load: loops filed as spot effects become switched-off layers, music among the ambience layers is switched off. Spot effects only ever fire short sounds.
- Library: loops kept in an effects folder but repeating on the environment channel count as ambience.
- New setting (on by default): when a soundscape with music starts a Syrinscape mood, the mood's own music elements are stopped.
- Drag a soundscape card into a journal page to add its play link. Copied and dragged links use the soundscape's id.
- Import from Playlist Plus: soundscapes, and journal links that played them, with undo for the journal changes.
- A soundscape's music playlist now stops with the soundscape, even when its tracks are ambience.
- The Soundscapes tab shows one page at a time and caches tags, for worlds with hundreds of soundscapes.
- Combat music follows the fight: the director picks by the encounter's threat, switches to boss music when a much stronger foe is in the fight and to heroic music when the foes are nearly beaten. Picks rotate between fights and come from more than one playlist.
- Area soundscapes: a "Sounder: soundscape" region behavior plays a soundscape while the party is inside the region.
- Journal links: `@Sounder[name]` in a journal page becomes a play button; soundscape cards can copy their link.
- Mini player, compact director line, spot effect suggestions, faster tab switching.
