# Writing guidelines

These rules apply to all prose. `lint-prose` checks the rules marked **[lint]**. `check-prose`
judges the rest. A rule can be broken on purpose, but only once, for a clear effect, and the
chapter plan must say why.

## 1. Chapter endings

AI chapters end the same way. That is the most visible tic.

**Banned endings:**
- Reflection on change: "She knew nothing would ever be the same." / "Everything had changed."
- Wondering about consequences: "He wondered how this would affect the System." / "What would
  tomorrow bring?"
- Ominous foreshadowing with no content: "Little did he know…" / "But that was a problem for another day."
- A moral or lesson summary: "Maybe strength wasn't about levels after all."
- Going to sleep, watching the sunset, or "for now, it was enough."
- A rhetorical question as the last line.

**Instead**, the last paragraph must give the reader something **new**: a fact, a decision, an
action, a line of dialogue, an arrival, a number that changed, a concrete image. Stop in motion,
not in reflection. Cut the last paragraph and check: if the chapter is better without it, keep it cut.

**Ending types.** Record one in memory for each chapter: `action`, `dialogue`, `reveal`,
`decision`, `image`, `cliffhanger`, `quiet-cut`. The type is the kind of the last new thing (the
hook). One short beat after it that only reacts to it (a look, a pause) keeps its type: a last line
of dialogue with a look after it is `dialogue`. Two consecutive chapters must not use the same
type. A book uses `cliffhanger` for no more than one chapter in three.

## 2. Chapter openings
- No recap of the previous chapter.
- No waking up, no weather, no "The sun rose over…".
- Start inside a scene, with a character who does something or wants something.

## 3. Sentence rhythm
- **[lint] Staccato runs**: no more than 2 consecutive sentences under 6 words. The exception is a
  fast action beat, and even then, never 3 with the same subject or structure.
  Bad: "It was cold. It was dark. Dark was good."
- **[lint] Repeated openings**: no 3 consecutive sentences that start with the same word or
  structure ("It was…", "He…", "The…").
- **Anadiplosis**: do not start a sentence with the last word of the one before for effect
  ("…dark. Dark was good."): the echo that makes a beat sound deep. A chain of reasoning, where
  each step takes up the last term of the step before because the character thinks in links
  ("…from Body Writs. Body Writs were signed by working people, so…"), is permitted.
- **Triplets**: no automatic lists of three ("cold, dark, and silent"). Use one precise item, two,
  or four. If you use three, the third must add something.
- **[lint] Clause chains**: no sentence with 2 or more clauses joined by ", and" / ", but" / ", so"
  (a triplet of clauses). Each "and" then only means "next". Subordinate one clause, or use a
  conjunction that names the relation ("when", "because", "until"). Split only when the parts are
  not linked, and never into a run of short sentences.
  Bad: "Then they were gone, and the sand was gray and pocked, and the sea came in over it."
  Better: "When they were gone, the sand lay gray and pocked, and the sea came in over it."
- **[lint] Commas**: at most 4 commas in one sentence. Subordinate a clause, or move one clause to
  the next sentence.
- **Contrast framing**: never, in narration or dialogue: no "It wasn't X. It was Y." / "That's not X.
  That's Y." / "not X, but Y" / "Not because X, but because Y". Say the Y plainly.
- **[lint] One-line paragraphs for drama**: at most 2 per chapter, and never 3 in a row.
- **[lint] Em dashes**: at most 3 per 1,000 words.
- **[lint] Short runs**: no more than 3 consecutive narration sentences under 10 words. Join the
  linked actions and thoughts: an action and its result, a cause and its effect, two things that
  happen at the same time. A fast action beat can be the exception.
  Bad: "Ivo found the rope. It was wet. He tied it to the post. Then he went down."
  Better: "Ivo found the rope, still wet from the seep, and tied it to the post before he went down."
- **Sentence length**: vary it because the content needs it, not because of a pattern. In narration,
  most sentences have 10 to 25 words, and some are longer. A short sentence lands because longer
  sentences are round it. The voice samples set the length for the project.

## 4. Banned words and phrases [lint]
testament to, tapestry, symphony (of), dance (as a metaphor), palpable, visceral, electric (air or
tension), unspoken, delve, intricate, a flicker of, something akin to, in that moment, the weight
of (the words, the world), a breath he didn't know he was holding, let out a breath, jaw
tightened/clenched, eyes widened, voice barely above a whisper, the silence stretched, a beat
passed, time seemed to slow, the air grew thick, shivers down (her) spine, ozone, the copper tang
of blood, somewhere a dog barked, for the first time in a long time, impossibly (+adjective),
couldn't help but, a mix of X and Y, it was as if, sent a jolt, the world narrowed, every fiber of
his being, smirk, padded (walking), orbs (eyes), steeled himself.

The project can add or remove words in `project.yaml`.

**[lint + review] American English**: the prose uses American spelling and American words, in the narration and in the speech. Spelling: gray, color, armor, center, leveled, realize, defense, toward. Words: elevator (not lift), line (not queue), apartment (not flat), flashlight (not torch), trunk and hood of a car (not boot and bonnet), trash, sidewalk, truck, gas, mom, two weeks (not fortnight), "at the hospital", "on the weekend", "gotten". A character from another country can use other words when their voice card says so; the spelling stays American. `lb lint` finds the clear cases, and the judge reads the words that also have an American sense. A project in another English sets `lint.dialect: any` in `project.yaml`.

**[lint] Names**: every character, place and thing gets a name from the setting's own language,
class and history: a digger's son in a slate town is Ivo or Pell. These 20 names are the ones that
AI fiction overuses, and a reader who knows AI fiction knows them; they are never used, and the
project cannot remove them: Elara, Kael (Kaelen, Kaelin, Kaelyn, Kaela), Lyra, Thorne, Voss, Kira,
Vance, Vex, Eleanor, Elena, Marcus, Mara, Anya, Eira, Aldric, Zara, Althea, Elias, Arin, Hartley.
`lb lint` checks the prose, and `lb validate` checks the planning files.

**[lint] Gestures that repeat**: the same body tell (a nod, a sigh, a clenched fist, a raised
eyebrow) at most twice per chapter. The same simile never twice in a book.

## 5. Dialogue

AI dialogue fails in three directions. It is too complete, too articulate and too self-aware, and
everyone sounds the same. Or it is so quiet and indirect that the reader cannot see who the
characters are, or if the scene is a joke, a fight or a threat. Or it is a chain of short, clever
lines with nobody feeling anything: each character tops the line before, the POV character has no
reaction, and the scene reads like a script. Good dialogue has subtext **and** text, and it has
people in it: some things are said at an angle, some are said plainly, and the reader feels what
each line does to the people who hear it. And the talk gets something done: the characters think,
argue and decide in it.

- **The tone is clear; the reason can stay hidden.** Subtext hides *why* a character says a line.
  It does not hide *how* they say it. By the third exchange, a reader can name the tone of the
  scene: a joke, sarcasm, an argument, a threat, tenderness. When the scene has a `tone` in the
  chapter plan, that is the target.
- **Subtext and text.** In most exchanges, the important thing is said at an angle: a character
  answers a different question, gives a non-answer, interrupts or lies. But the turn of a scene
  (a confession, a threat, a refusal, a decision) is often said plainly, and it hits harder after
  the indirect lines. A scene where every line is indirect is flat.
- **Not every question gets a direct answer**, and not every question avoids one.
- **Feelings are said when the character would say them.** A blunt character, a breaking point
  or a confession can put a feeling in words: short, in the speaker's own voice, and it costs them
  something or changes the scene. The fault is the explained feeling that no person says ("I'm
  angry because you lied to me"), and a feeling that the scene already showed.
- **Therapy language belongs to the characters who would use it**: a healer, a counselor, a
  character from our world. Put those words in their voice card's `vocabulary`. From anyone else,
  in casual speech, it is out of place: "I hear you", "that's valid", "boundaries", "process
  this", "I need you to understand", "space", "trauma".
- **Distinct voices**: each line sounds like its speaker's voice card. Test: remove the tags.
  If you cannot tell who speaks, rewrite it.
- **Voices under pressure**: when a scene puts a character in one of the `states` of their voice
  card (angry, afraid, lying, close), their speech changes as the state says, and it is still
  their voice. A character who talks the same when calm and when afraid is one note. Use the
  state's `tell` at most once in a scene.
- **The talk does work.** Characters use talk to get things done: they reason aloud, propose,
  object, bargain, set a condition, plan, and test an idea against the other's mind. A turn carries
  a thought (a reason, an offer, a doubt), not only a jab. Two clever people who disagree are more
  fun to read than two people who score points.
- **Each speaker has a want.** In a scene with dialogue, the chapter plan gives each speaker a want
  in the talk (the scene's `wants`). Each speaker goes after it in their own way, and the talk
  moves when a want meets resistance: a speaker pushes, gives ground, changes the subject, or
  tries another way. The want shows in these moves; the speaker seldom says it aloud. A line can
  also serve no want: small talk, a false start, a joke that fails.
  People talk like that too, so not every line must work.
- **Personality is on the page.** The card's `humor` shows when the scene allows it: a dry
  character is dry on the page, and the reader sees it.
- **Sarcasm needs a truth that the reader knows** and that the line contradicts. Give the reader
  that truth before the line, or in the answer to it.
- **Banter comes from character.** Each speaker jokes in their own way, from their voice card, not
  in one shared register. Most wit rides on a line that also says something plain: the joke is the
  tail of a real answer ("He despises me. A feeling I return, so it evens out."), not a separate
  volley. A back-and-forth of quips is one exchange, not the scene: each quip answers the previous
  line and raises the stakes, and the exchange ends when one character wins, loses, leaves, or
  drops the joke and says a plain thing. A scene that the plan
  marks as funny has jokes that land. A scene with no reason for a joke has none. The example in
  a card's `humor` is one kind of joke, not the way that the character talks.
- **Most talk is plain.** Banter and sparring belong to the characters whose voice card `humor` or
  relationship `talk` asks for them, and only between those characters. Everyone else, and the same
  characters with other people, talks in a natural way: they ask, answer, agree, worry, explain
  badly, and change the subject. The dialogue voice sample shows one pair; its speech pattern is
  theirs, not the book's.
- **[lint] Quips are a spice.** A scene has at most one run of quick one-line turns, and at most
  one line that only tops the line before it. At most 4 short turns (8 words or fewer each) in a
  row. After about four quick exchanges, something slows the scene: a longer turn, a line that lands and
  hurts, a silence that the POV character feels, a thought, a reaction in the body. A short beat
  on a short turn does not slow the scene. A reaction or a thought of 15 words or more does, after
  the line or in its own paragraph, and so does a longer turn. Not every
  line is clever, and not every line tops the one before. Most people answer plainly most of the
  time.
- **[lint] Few echo toppers.** An echo topper is a short reply that takes a word from the line
  before and turns it ("Brave." / "Brave? Stupid."). One in a chapter can be good; three is a tic.
- **People talk like people.** Speech is less tidy than narration. A character starts a sentence
  and changes it, repeats a word, answers half a question, trails off, says "well" or "look" or
  "I don't know" in their own voice, and talks over someone. Under strong feeling, speech breaks
  first: it gets shorter, or it runs on.
- **No "As you know"**: characters do not tell each other things they both know.
- **[lint] Turn length follows the moment.** Most turns are a full sentence or two. In a chapter
  with 20 turns or more, the median turn has at least 8 words, and at most 45% of the turns have 6
  words or fewer. A turn is longer because it says more: a reason, an offer, a doubt. A quick
  exchange is 1–3 sentences a turn. A character who
  is upset, pleading, confessing, persuading, telling what happened or thinking aloud can talk
  longer, and the turn is less tidy: it stops, restarts and goes back. A lecture, an info-dump or
  a monologue that the moment does not need is a speech: it needs a reason in the plan (a villain
  monologue needs a very good reason).
- **No wise aphorisms** from mentors ("Strength isn't in the blade, it's in the heart").
- **Show how a line is said.** At the lines that matter, the reader hears the delivery: the voice
  (it cracks, goes flat, gets too loud, goes careful), the face, the hands, the pause before the
  answer, the look that does not meet the other's eyes. Put it in a beat or a short clause next
  to the line, from what the POV character sees and hears. Each other character's feeling shows
  on the outside: the reader can tell when someone is hurt, scared, pleased or angry, even when
  their words hide it.
- **Tags**: mostly "said" and "asked", or no tag. No adverbs on tags ("she said softly"): show the
  delivery in a beat instead ("Her voice had gone very quiet."). No fancy verbs (hissed, growled,
  breathed) unless the sound is literal.
- **Action beats**: most turns stand with no beat. A beat is not a gesture with no meaning: it
  shows a feeling, a change in the scene or who speaks. Put the POV character's thought and
  reaction in their own paragraph at the turns that matter, not a small gesture on every line. A
  scene with no beats and no reactions reads as a script.
- **Chemistry.** When two characters of a relationship file talk, they are alive to each other.
  People who like each other do not only spar. One notices a specific thing about the other. Each answers what the other meant, not only what
  they said. They push on each other a little (the `friction` of the file), and they use their
  private words (its `talk`, which says how the pair is at ease). The timing is theirs: a pause, an interruption, a line the other did
  not expect. Chemistry is plain talk, not a bigger number of jokes: most of their turns have
  interest in the other person (a real question, an answer that gives something, a task talked
  through, a small kindness with no joke on it, an easy silence, a turn of two or three sentences
  that is not tidy). The pair's running joke (a correction, a pun and its grade, an order to eat, a pet
  name, a standing threat of care)
  comes at most once in a scene, and it is not the first thing that they say. Other pairs talk as
  people who know each other less.
- **Names**: characters rarely say each other's names in conversation.
- **Conflict is not resolved by one honest talk.** Agreement costs something or comes slowly.

## 6. Emotion and narration
- **The POV character feels it, on the page.** At each turn that matters (a hit, a loss, a threat,
  a kindness, a confession, a line that hurts), the reader knows how it lands in the POV
  character: what their body does (the throat goes tight, the hands go cold, they cannot look
  up), what they think in their own words, what they want to say and do not, a memory that rises
  and is pushed down. Give it a sentence or a short paragraph, not an essay. A scene where the POV
  character only observes and answers is flat, however good the lines are.
- **Showing comes first; naming is not banned.** Show a feeling through the body, the voice, an
  action and the POV character's thoughts. The POV character can name their own feeling in their
  own words when it adds something ("He was afraid, and he hated that she could see it"). The
  fault is a name that only repeats what the page already showed, or a label with no body in it
  ("He felt sad.").
- **The wound stays under the page.** A character's `wound` is for the writer. The prose shows it
  only in what the character avoids, refuses or cannot say: no flashback, no memory told in full,
  and no line that explains it. A plan that reveals the wound names it in an `exceptions` entry.
- **The contradiction shows without comment.** When a scene allows, the character does the thing
  that goes against their type, and the narration does not explain it.
- **Do not explain the meaning of a scene** after it happens. Trust the reader.
- **No hedges**: somehow, seemed to, almost as if, a sort of.
- **Specific, not generic**: "a chipped enamel mug", not "a cup". Use the setting's own words and objects.
- **Show how a character looks.** When a character comes on the page for the first time in the book,
  or comes back after a long gap, show 1–2 details from their `appearance`: what the POV character
  notices, or what the character does ("ink to the wrist as she took the token"). Never a list of
  looks, and never a mirror. Show the POV character through what their body does and feels. When a
  character comes back, bring back one `signature` detail, but not in every scene. After a change of
  the appearance (a new scar, a rank mark), show it the first time the POV character sees it.
- **No tidy resolution**: characters make wrong choices, and some scenes end worse than they started.

## 7. LitRPG specifics
- **Status windows** only where a change matters to the scene. Do not show the full sheet each
  chapter. Show the delta, and use the project's window template in the same format each time.
  When `project.yaml` has `windows: off`, there are no status windows: show each gain through
  what the character can now do, and what it cost.
- **Stats must match the fold.** Never write a number from memory.
- **Notifications**: vary how the hero reacts to them. No "Ding!" spam, and no stream of 10
  notifications in a row unless it is a planned moment.
- **Power has a cost**: gains come from effort, risk or sacrifice that the reader saw on the page.
- **No meta-musing about the System** as filler ("He wondered what the System had planned.").
  System questions must lead to action or a plot thread.
- **Fights**: clear geography, a changing situation, and a cost. Not a list of moves.

## 8. Repetition across the book [lint + review]
- Keep a phrase log in memory: similes, notable images, character gestures, ending types.
- A simile, image or gesture of the phrase log does not come back in the book, in the same words
  or in other words. The prose checker compares each chapter with the whole log (`lb phrases`).
- The same distinctive phrase must not occur twice in a book. A phrase or simile from a voice
  sample counts too: copy the voice of the samples, not their words.
- A character's verbal habit is shown, but at most once every few chapters. It is a spice, not the meal.
- **Deadpan category lines**: at most 2 in a book. The line names a thing as its plain category,
  then closes the joke with a flat general truth about that category: "It was a $300 hat, and hats
  do not answer." Its forms: "It was a [noun], and [nouns] do not [verb]", or "[Noun]s did not
  [verb]. This one did not either." The phrase log counts them (`lb phrases`). Give a third joke a
  different shape: an understatement, a character's reply, a detail that undercuts the moment.

## 9. Voice [review]
The three voice samples are the reference for the narration. Each chapter sounds like the same
writer wrote it. They are not the reference for how characters talk: each character speaks by their
voice card, and each pair by their relationship's `talk`. Take from the dialogue sample how much
feeling, delivery and reaction surround the lines, not the rhythm of its exchanges. Compare each scene with the sample of its kind (dialogue, action or quiet) on:
- **Vocabulary and register**: the same kind of words, from the same world. No sudden literary,
  modern or formal words that the samples never use.
- **Sentence rhythm**: sentence length and variety like the sample of that kind of scene.
- **POV distance**: at least as close to the POV character's thoughts and body as the samples,
  and closer at the turns of a scene. Never in another character's head, and never a narrator
  who knows more than the POV character.
- **How much the narration explains**: as much explanation of the world and the plot as the
  samples, and no more. Interior thought and feeling are not explanation: §6 asks for them at
  each turn that matters, even where a sample is sparse.

## 10. Revision rules
- Fix only the flagged spans. A full rewrite brings in new tics.
- After a fix, run the lint again on the changed paragraph.
- When two rules conflict, the story bible and the voice samples win over these guidelines.

## 11. Clear by default [review]

This section is a default, not a style. Use it when nothing asks for more. Richer prose is
correct when one of these asks for it:
- the `prose-style` decision in `bible.md` (the user asked for dense, lyrical or ornate prose)
- a scene that needs it (a dream, a vision, an old text, a character who speaks that way)
- the chapter plan, which lists `plain.words` or `plain.terms` in `exceptions`

Even then, a reader must be able to follow the sentence.

- **Plain words and sentences.** Use the common word before the rare one. A sentence can hold
  several ideas when the content links them and a reader can follow it in one read: join them with
  a conjunction or a subordinate clause that shows how they relate. Split a sentence only when a
  reader must read it twice. One image or metaphor in a paragraph is enough; do not put one in
  every sentence.
- **New terms, few at a time.** A new term is a name, title, place, creature, custom or System
  term that the reader meets for the first time in the book. At most one new term in a sentence,
  and at most two in a paragraph. Until a name matters to the scene, use a common word ("the
  guard", not "the Tithe-warden of the Low Gate"), and bring the name in later.
  Bad: "Hale showed his Body Writ to the Low Gate reeve and paid the tithe-copper."
  Better: "Hale showed the guard his Body Writ and paid."
- **Pronouns and subtext stay.** This section changes words and density only. Keep a pronoun when
  the reader can tell who it means, and leave implied meaning implied.

## 12. Grammar [review]

Standard grammar is the default. Voice can break it: a character's speech, a clipped action beat or
one hard fragment. The writer does it on purpose and for a reason a reader can see.
`check-prose` reports a break as a `warn`, and as an `error` only when the sense is unclear.

- **Comma splices and run-ons.** Join two full clauses with a conjunction, a semicolon or a full stop,
  never with a comma alone. Do not run three or more clauses together without a stop.
- **Fragments.** A fragment stands for a reason: voice, speech, or one hard beat. It never stands where
  the sense needs a subject or a verb, and never twice in a row for effect.
- **Conjunctions show the relation.** Use the word that says how two clauses relate: "because",
  "but", "so", "while", "until". "And" is for things that go together, not for "next". Sentences
  with no conjunction at all, where the relation matters, read as a list of events.
- **Commas.** Put a comma after an opening clause or phrase, round an aside, and before a conjunction
  that joins two full clauses. Put none between a subject and its verb, and none before a conjunction
  that joins two verbs with one subject.

## 13. Tension and stakes [review]

Each chapter plan has `stakes`: what the POV character can lose in the chapter, and why it matters
to them. Each chapter plan also has a `tension` level from 1 to 5, inside the book plan's range. The
level sets the urgency of the chapter. It does not set its tone: a funny scene can be at level 4,
because a joke under pressure is still a joke. A cozy book keeps a low range, and each of its
chapters still has a conflict.

- **The stakes are on the page.** Before the turn of the chapter, the reader knows what the POV
  character can lose. Show it through a thought, a line of dialogue, a price, a deadline or an object
  (the letter, the empty cell, the ranking on the door). Show it once, clearly, and do not repeat it
  in every scene. A scene with its own `stakes` shows those too.
- **Each level reads differently:**
  - **1, quiet**: room for small talk, the workshop, the setting and jokes. There is still a
    conflict, and a small loss is possible.
  - **2, low**: something is at risk, but not yet close. A question or a rival keeps the pages moving.
  - **3, rising**: the cost is named, and a scene can go wrong. Fewer digressions, and each scene
    moves the stakes.
  - **4, high**: a clock (a tide, a deadline, air that runs out) or an enemy that acts. The scenes
    are shorter, the choices are harder, and at least one thing is lost or damaged on the page.
  - **5, climax**: all of the stakes of the book at once. The climax spans 2 or more chapters:
    the first ones raise the stakes and take away the protagonist's options, and the last one is
    where the protagonist decides it by their own choice or act. Nobody rescues them. The cost is
    paid on the page.
- **The events make the tension, not the words.** A high level comes from time, danger and cost.
  It does not come from inflated emotion, from a narrator who says that the moment is tense, or
  from a character who shouts what they feel. Sections 4, 5 and 6 still apply at level 5.
- **A bonding chapter rests the reader, and still moves.** A chapter plan with `bonding: true` puts
  characters together with no clock and no enemy that acts: a meal, a repair, a walk, a game, a
  night on watch. Its value shift is in a relationship: at the end, the two stand in a different
  place (a first trust, a joke that is now theirs, a door that stays closed). Its conflict is small
  and inside the relationship: a secret almost said, a joke that touches a wound, an offer that is
  refused. The outside plot stays in the background, and nobody explains the relationship aloud.
- **Some scenes are lost.** The `result` of a scene in the plan (`win`, `loss` or `mixed`) is the
  target. A `loss` stays a loss on the page: the character does not get the goal back in the next
  paragraph.
