# Mac Widgets (GNOME Shell)

Widgets de escritorio estilo macOS para GNOME Shell: reloj, calendario, música, sistema y clima.
Se arrastran con el mouse y se acomodan solos en una grilla.

- **Reloj:** analógico, con la hora local.
- **Calendario:** el mes actual con el día de hoy marcado.
- **Música:** lo que está sonando (MPRIS: Spotify, navegadores, etc.) con controles.
- **Sistema:** uso de CPU, RAM, disco y temperatura.
- **Clima:** temperatura y estado del tiempo de tu ciudad (datos de [Open-Meteo](https://open-meteo.com/)).

Requiere GNOME Shell 51.

## Instalación manual

```bash
git clone https://github.com/alanzelada/gnome-desktop-widgets.git \
  ~/.local/share/gnome-shell/extensions/mac-widgets@alanzelada
glib-compile-schemas ~/.local/share/gnome-shell/extensions/mac-widgets@alanzelada/schemas
```

Cerrá sesión y volvé a entrar, y activala con:

```bash
gnome-extensions enable mac-widgets@alanzelada
```

Los widgets visibles, la ciudad del clima y las unidades se configuran desde las preferencias
de la extensión (app Extensiones).
