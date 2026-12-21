//! Minimal parser for Valve's text KeyValues format (libraryfolders.vdf,
//! appmanifest_*.acf). Keys are matched case-insensitively.

use std::collections::BTreeMap;

#[derive(Debug, Clone)]
pub enum Vdf {
    Str(String),
    Obj(BTreeMap<String, Vdf>),
}

impl Vdf {
    pub fn get(&self, key: &str) -> Option<&Vdf> {
        match self {
            Vdf::Obj(m) => m.get(&key.to_ascii_lowercase()),
            _ => None,
        }
    }
    pub fn str(&self, key: &str) -> Option<&str> {
        match self.get(key) {
            Some(Vdf::Str(s)) => Some(s.as_str()),
            _ => None,
        }
    }
    pub fn entries(&self) -> Vec<(&String, &Vdf)> {
        match self {
            Vdf::Obj(m) => m.iter().collect(),
            _ => vec![],
        }
    }
}

struct Lexer<'a> {
    chars: std::iter::Peekable<std::str::Chars<'a>>,
}

enum Tok {
    Str(String),
    Open,
    Close,
}

impl<'a> Lexer<'a> {
    fn next(&mut self) -> Option<Tok> {
        loop {
            let c = *self.chars.peek()?;
            if c.is_whitespace() {
                self.chars.next();
            } else if c == '/' {
                // // line comment
                self.chars.next();
                if self.chars.peek() == Some(&'/') {
                    while let Some(c) = self.chars.next() {
                        if c == '\n' {
                            break;
                        }
                    }
                }
            } else if c == '[' {
                // Conditional like [$WIN32]: skip.
                while let Some(c) = self.chars.next() {
                    if c == ']' {
                        break;
                    }
                }
            } else {
                break;
            }
        }
        match self.chars.next()? {
            '{' => Some(Tok::Open),
            '}' => Some(Tok::Close),
            '"' => {
                let mut s = String::new();
                while let Some(c) = self.chars.next() {
                    match c {
                        '"' => break,
                        '\\' => match self.chars.next() {
                            Some('n') => s.push('\n'),
                            Some('t') => s.push('\t'),
                            Some(o) => s.push(o),
                            None => break,
                        },
                        _ => s.push(c),
                    }
                }
                Some(Tok::Str(s))
            }
            c => {
                // Unquoted token.
                let mut s = String::from(c);
                while let Some(&c) = self.chars.peek() {
                    if c.is_whitespace() || c == '{' || c == '}' || c == '"' {
                        break;
                    }
                    s.push(c);
                    self.chars.next();
                }
                Some(Tok::Str(s))
            }
        }
    }
}

fn parse_obj(lx: &mut Lexer) -> BTreeMap<String, Vdf> {
    let mut map = BTreeMap::new();
    while let Some(tok) = lx.next() {
        match tok {
            Tok::Close => break,
            Tok::Open => {
                // Stray brace: parse and discard.
                parse_obj(lx);
            }
            Tok::Str(key) => match lx.next() {
                Some(Tok::Str(v)) => {
                    map.insert(key.to_ascii_lowercase(), Vdf::Str(v));
                }
                Some(Tok::Open) => {
                    map.insert(key.to_ascii_lowercase(), Vdf::Obj(parse_obj(lx)));
                }
                _ => break,
            },
        }
    }
    map
}

pub fn parse(text: &str) -> Vdf {
    let mut lx = Lexer { chars: text.chars().peekable() };
    Vdf::Obj(parse_obj(&mut lx))
}
