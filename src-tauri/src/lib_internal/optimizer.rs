//! Optimizador local de prompts — reglas puras, cero llamadas a API.
use once_cell::sync::Lazy;
use regex::Regex;

static FILLER_RES: Lazy<Vec<Regex>> = Lazy::new(|| {
    [
        // Español
        r"(?i)\b(por favor|porfa|porfis|gracias|muchas gracias|si no te importa|si es posible|muy bien|genial|vale|okey|okay|ok)\b",
        r"(?i)\b(hola|hey|qué tal|buenas|buenos días|buenas tardes|buenas noches)\b[,.!?\s]*",
        r"(?i)\b(me gustaría|quisiera|me preguntaba si|te quería pedir|a ver|pues)\b",
        // Inglés
        r"(?i)\b(please|thanks|thank you|kindly|if you could|if possible|hello|hi|hey)\b[,.!?\s]*",
        r"(?i)\b(i was wondering|i'd like|i would like|could you|would you mind)\b",
    ]
    .iter()
    .filter_map(|p| Regex::new(p).ok())
    .collect()
});

static TRIPLE_NL: Lazy<Regex> = Lazy::new(|| Regex::new(r"\n{3,}").unwrap());
static MULTI_SPACE: Lazy<Regex> = Lazy::new(|| Regex::new(r"[ \t]{2,}").unwrap());
static WS_BEFORE_PUNCT: Lazy<Regex> = Lazy::new(|| Regex::new(r"\s+([,.!?;:])").unwrap());
static DOUBLE_PUNCT: Lazy<Regex> = Lazy::new(|| Regex::new(r"([,.])\1+").unwrap());

#[derive(Debug, Clone)]
pub struct OptResult {
    pub text: String,
    pub original: String,
    pub saved_chars: usize,
    pub saved_pct: u32,
}

pub fn optimize(input: &str) -> OptResult {
    let original = input.to_string();
    if original.trim().is_empty() {
        return OptResult { text: String::new(), original, saved_chars: 0, saved_pct: 0 };
    }

    let mut out = original.clone();
    for re in FILLER_RES.iter() {
        out = re.replace_all(&out, "").to_string();
    }
    out = MULTI_SPACE.replace_all(&out, " ").to_string();
    out = TRIPLE_NL.replace_all(&out, "\n\n").to_string();
    out = out.lines().map(|l| l.trim_end()).collect::<Vec<_>>().join("\n");
    out = out.trim().to_string();
    out = WS_BEFORE_PUNCT.replace_all(&out, "$1").to_string();
    out = DOUBLE_PUNCT.replace_all(&out, "$1").to_string();

    let saved = original.len().saturating_sub(out.len());
    let pct = if original.is_empty() { 0 } else { (saved * 100 / original.len()) as u32 };

    OptResult {
        text: if out.is_empty() { original.clone() } else { out },
        original,
        saved_chars: saved,
        saved_pct: pct,
    }
}
