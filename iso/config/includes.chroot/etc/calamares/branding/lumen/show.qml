/* Slideshow de Calamares durante la instalación de Lumen.
   Se muestra con fondo #09090B a la derecha mientras el sidebar izquierdo
   muestra el progreso. Cada slide es un mensaje claro sobre qué es Lumen. */

import QtQuick 2.0;
import calamares.slideshow 1.0;

Presentation {
    id: presentation
    Timer {
        interval: 5000
        running: presentation.activatedInCalamares
        repeat: true
        onTriggered: presentation.goToNextSlide()
    }

    Slide {
        centeredText: "Bienvenido a Lumen.\n\nUn sistema operativo donde la IA no es una app — es parte del entorno."
    }
    Slide {
        centeredText: "Habla con Claude por voz.\n\nMantén pulsado el botón de la gema y dile qué hacer. Whisper transcribe y Ollama responde, todo local."
    }
    Slide {
        centeredText: "Importa tu setup de Claude existente.\n\nSi ya trabajabas con Claude Code en otra máquina, tráete tus proyectos, MCPs y configuración con un click."
    }
    Slide {
        centeredText: "Colabora en tiempo real.\n\nComparte un proyecto con otro Lumen y trabajad juntos, con tus Claudes coordinados sin pisarse."
    }
    Slide {
        centeredText: "Tus datos son tuyos.\n\nCero telemetría, audit log visible, sandbox estricto. Lumen nunca envía nada al exterior sin que tú lo inicies."
    }
    Slide {
        centeredText: "Casi listo.\n\nCuando termine la instalación, reinicia y arranca directo a Lumen. Tu onboarding de 60 segundos te dejará trabajando con Claude."
    }
}
