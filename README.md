# Genie's Project Moon Compendium

Homebrew and automated official effects for the Project Moon TTRPG Foundry system (`projectmoonttrpg`). Everything is
built with the system's own Easy Effects, so it behaves like the official items and can be edited the same way.

## Install

In Foundry, open **Add-on Modules**, then **Install Module**, and paste this into **Manifest URL**:

```
https://github.com/TheGenieOfTheCode/project-moon-compendium/releases/latest/download/module.json
```

Then enable **Genie's Project Moon Compendium** in your world. It needs version 0.1.5 or later of the Project Moon
TTRPG system.

## What's inside

### Emotion (Advanced Rule)

The rulebook's Emotion rules, automated with nothing to paste:

- **Emotion** builds during combat: +1 per Clash Win, -1 per Clash Lose, +1 for a Stagger or Takedown (which the player can give to an ally). Each change posts a chat message.
- **Dispositions** (all 10) change how Emotion is gained. Set a preset on the sheet's Combat tab (Random by default); when combat starts the GM gets one window to adjust everyone. Impassioned, Multifaceted and Mercurial are supported.
- **Techniques** (all 18) are picked in the system's Choose a Skill and Retaliate dialogs and paid in Emotion; "On Action" ones and Meditation are used from the Emotion panel (token HUD or sheet).
- Assists and items used on an ally are counted for you. Gains the game can't see (converting to a Block, the 2-Handed free attack, a sacrificed limb) have buttons in the Emotion panel.
- With the Fervor augment, a **Fervor** status on the token shows its Dice Power Up, like Strength.
- A world setting picks who builds Emotion: everyone, or player characters only.

The **Homebrew Setup** compendium has an "Emotion: How It Works" journal.

### Mysteries (E.G.O)

From *Maxo's Abnormal Mystery Research*, pages 10 to 13:

- A **Mysteries** row on the sheet's Combat tab picks which kinds a character has: Awakened, Permanent, Manifested.
- **Awakened**: a skill with its own dice that costs Sanity (SP) instead of Light. Set its type and SP cost on its Mystery tab; the EP follows.
- **Permanent**: any weapon, outfit or tool can be a Permanent Mystery, or two weapons a Dual Weapons pair, with the bigger EP budget.
- **Manifested**: an augment you switch on from the sheet or the token. It adds the **Manifested E.G.O** status, can change the name and token, and turns on its Mystery Effects. Activation Requirements are chat reminders.

The **Homebrew Setup** compendium has a "Mysteries: How It Works" journal.

### Boi's Homebrew (from *Boi's Homebrew Effects List*)

| Item | Type | What it does |
| --- | --- | --- |
| Vengeance's Mark | Status | Picks itself: the enemy who dealt the most damage to your side last round. One at a time. |
| Marked For Vengeance | Augment effect | Turns Vengeance's Mark on for your side. |
| Vengeance Tattoo | Augment effect | +N attack Dice Power against the marked target (max 2). |
| Checking The Book | Skill effect | On a clash win against the marked target: 2N Tremor and N Frostbite next round. |
| Chains Of Loyalty | Skill effect | Against the marked target: N Strength and N Endurance next round to an ally you pick. |

Vengeance's Mark needs a few lines in the world's Easy Effects script. The **Homebrew Setup** journal has them, with
install steps and the one setting: whether the mark re-picks every round, re-picks and clears, or stays put until its
holder can't fight (the default).

### Official Rows (Automated)

The system ships these "give to another character" effects without automation. This pack has working copies with the
same names; the player picks the character from a list. The pack gets priority 10 the first time a GM loads the module,
so the compendium browser shows these copies instead of the originals.

- Give Poise, Give Critical, Give Haste, Give Strength, Give Endurance, Give Protection, Give Stagger Protection,
  Give [Type] Protection
- Charge - Protection, Charge - Stagger Protection, Charge - Type Protection, Charge - Charge Barrier,
  Charge - Strength, Charge - Endurance, Charge - Haste (these also offer yourself)

### For your own effects

Any Easy Effects script can open the same picker:

```
proc "Give Ally: (N) Strength, (N) Endurance next round";
proc "Give Self Or Ally: (N*2) Protection next round";
```

## Development

- Sources: `src/<pack>/*.json` and `world-scripts/vengeances-mark.txt`.
- `node tools/build.mjs` builds `packs/` (the setup journal gets the world script inlined).
- `node tools/deploy.mjs` copies the module into Foundry's `Data/modules`.
- Run both with the Foundry server stopped.
- Publishing a GitHub release builds `module.zip` and the release's `module.json`.
