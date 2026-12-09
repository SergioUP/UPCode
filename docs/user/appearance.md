# Appearance and themes

On web and desktop, open **Settings → Appearance** to choose a theme and follow the system
appearance or stay in light or dark mode. To use different themes for light and dark mode, select
the corresponding preview within each theme. Appearance preferences are saved separately on each
device or browser.

## Shinobi

Shinobi is the default on web and desktop when the client has no saved theme. Choose it in
**Settings → Appearance** to use the charcoal palette, vermilion accents, and ink landscape.
The **Shinobi** section lets you replace the wallpaper or adjust its opacity, darkness, blur,
and accent intensity. Use **Glass opacity** to adjust panel transparency. Activate **Focus mode**
for solid panels with no artwork or ambient motion. Ambient fog is off by default and respects
system motion preferences. Use **Typography** to choose interface, code, and terminal fonts and sizes.

On iOS and Android, select Shinobi in Appearance to use its dark palette.

On web and desktop, use **Change theme** in the command palette to select a theme without leaving chat.
Press **Cmd+Option+A** on macOS or **Ctrl+Alt+A** on Windows/Linux to open the theme picker directly.
Use **Change appearance** in the command palette to choose System, Light, or Dark independently of
the theme. **Cmd+Option+Shift+A** on macOS or **Ctrl+Alt+Shift+A** on Windows/Linux cycles through
those modes. Customize these shortcuts under **Settings → Keybindings**.

On mobile, open **Settings → Appearance**. Mobile has its own themes and text,
code, and terminal preferences. It does not follow environment themes or defaults.

On Android 12 or newer, choose the **Material You** theme in Appearance to use colors from
your wallpaper. Selecting another theme replaces those colors. Like other themes, Material You
can be selected separately for light and dark appearances.
Android uses **Material You Layout** by default unless you have turned it off in Appearance.
It changes shapes, spacing, and controls independently
of the selected theme.

## Composer context

Git-backed projects show branch and worktree controls below the composer while you create a thread.
The controls retreat as the composer docks after you send the first message.

Turn on **Composer context** to keep those controls visible after the thread starts. This preference
applies to the web and desktop clients.

## Motion

The main sidebar, right panel, and terminal drawer open and close immediately by default. Move the
**Panel animations** slider above 0 ms to add motion, up to 400 ms, unless reduced motion is enabled
in your operating system. Moving between threads always snaps to the selected thread's panel state
without replaying its transitions.

## Appearance Studio

**Obsidian Glass**, **Nexus**, and **Cyberpunk** are available in **Themes**. Web and desktop
also offer a themed welcome for these themes and Shinobi. Open a new conversation to try it.
Quick actions fill the composer, so you can edit the prompt before sending it.

In **Animated Backgrounds**, choose a style and scope. **Theme Recommended** follows the active
theme. **Visual Effects** offers **Professional**, **Balanced**, and **Immersive** profiles.
Use **Performance** to set a background frame limit or pause it during an active conversation.
Backgrounds and cursor effects are independent of your theme and respect reduced motion.

## Cursor effects

On web and desktop, open **Settings → Appearance → Cursor Effects**. Move or click the mouse
in a preview before selecting a style. New styles start with **Professional** settings. Use
**Balanced** or **Immersive** for stronger effects and **Fine tuning** to adjust the preview.
Choose **System Default** to turn the effects off. Cursor preferences are saved in the client,
and the effects pause when the system requests reduced motion.

## Custom themes

On web and desktop, choose **Create theme** to adjust a palette, or import a UPCode or VS Code
theme. The theme editor's color picker lets you select an area of the app to find the color to
change. Export your theme as JSON to share it.

## Environment themes

Environment themes and defaults come from the server serving your web app or the desktop app's
main local environment. app.upcode.codes and additional connections do not use them.

Select a published theme in **Settings → Appearance** to follow its palette as the server updates
it. **Duplicate** makes an independent copy you can edit. A saved custom theme with the same ID
takes precedence. If the server stops publishing the selected theme, UPCode falls back to its
standard theme.

Run this on the server to set a default and switch connected clients to it:

```bash
upcode theme set nightfall
```

Clients that are offline apply it when they reconnect. Each client applies the setting once;
choosing another theme afterward sticks until the next `upcode theme set`. Run the command again to
reapply it, even if the name is unchanged.

`upcode theme clear` removes the default without changing anyone's current theme. `upcode theme show` lists
the default and published themes.

### Publish a theme

Save a theme exported from UPCode into `~/.upcode/userdata/themes/` on the server, or the `themes`
directory under your custom state directory. The filename supplies the theme ID: `nightfall.json`
can be selected with `upcode theme set nightfall`. Keep the filename stable when updating its colors.
Do not use `system`, `light`, `dark`, or a built-in theme's ID.

For an integration that generates a palette, this shorter format also works:

```json
{
  "name": "Nightfall",
  "appearance": "dark",
  "canvas": "#1a1b26",
  "accent": "#7aa2f7",
  "colors": {
    "terminalSelection": "#292e42",
    "error": "#f7768e"
  }
}
```

Set `appearance` to `light` or `dark` and supply hex colors for `canvas` and `accent`. UPCode
generates the rest. The optional `colors` overrides use the names in the theme editor's advanced
view.

Write updates to a temporary file and rename it into place so clients never read a partial theme.
Invalid files are not published.

## Agent Bar on Windows

In the Windows desktop app, turn on **Settings → GUI → Agent Bar** to keep open threads visible.
Settled threads leave the bar. Idle threads show their project icon without a status badge.
Click an icon to open its thread. Drag the top handle to move the bar
between monitors, or use its notification-area menu to hide it or change whether it stays on top.
