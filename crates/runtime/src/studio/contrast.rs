//! A pair of independently rendered boards may still be one creative idea.
//! Only a grounded assessment groups variants. There is no style similarity score.
use super::*;

#[derive(Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum Author {
    Agent,
    User,
}

#[derive(Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum Verdict {
    Variant,
    Distinct,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Assessment {
    first: String,
    second: String,
    first_sha256: String,
    second_sha256: String,
    author: Author,
    verdict: Verdict,
    evidence: String,
    effect: String,
    #[serde(default)]
    next_question: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Opinion {
    verdict: Verdict,
    evidence: String,
    effect: String,
    next_question: String,
}

pub(super) fn check_pair(doc: &Studio, pair: &[String; 2]) -> R<()> {
    let [a, b] = pair;
    require(a != b, "DIFFERENT_BOARDS_REQUIRED")?;
    for key in pair {
        doc.board(key)?;
    }
    require(
        !doc.contrasts.iter().any(|old| {
            old.author == Author::User
                && ((old.first == *a && old.second == *b) || (old.first == *b && old.second == *a))
        }),
        "USER_DECISION_PROTECTED",
    )
}

// Only the coordinator can assign image identities, provenance and authorship.
pub(super) fn opinion(
    s: &mut Store,
    mut doc: Studio,
    pair: &[String; 2],
    hashes: &[String],
    answer: Value,
) -> R<()> {
    check_pair(&doc, pair)?;
    let [first_sha256, second_sha256] = hashes else {
        return fail("CAPTURE_MISMATCH");
    };
    let parsed: Opinion = serde_json::from_value(answer).map_err(|_| "LOCAL_INVALID_ANSWER")?;
    let review = Assessment {
        first: pair[0].clone(),
        second: pair[1].clone(),
        first_sha256: first_sha256.clone(),
        second_sha256: second_sha256.clone(),
        author: Author::Agent,
        verdict: parsed.verdict,
        evidence: parsed.evidence,
        effect: parsed.effect,
        next_question: parsed.next_question,
    };
    record(s, &mut doc, review)?;
    doc.commit(s)?;
    Ok(())
}

fn view(s: &Store, doc: &Studio, id: &str, audience: library::Audience<'_>) -> R<Visual> {
    let board = doc.board(id)?;
    let study = doc.study(&board.study_id)?;
    if !matches!(audience, library::Audience::Local) {
        library::check(s, &study.sources, audience)?;
    }
    gallery::validate_study(s, study)?;
    Ok(board
        .frames
        .get("desktop")
        .ok_or("DESKTOP_REQUIRED")?
        .clone())
}

pub(super) fn packet(
    s: &Store,
    doc: &Studio,
    first: &str,
    second: &str,
    audience: library::Audience<'_>,
) -> R<Value> {
    require(first != second, "DIFFERENT_BOARDS_REQUIRED")?;
    let a = view(s, doc, first, audience)?;
    let b = view(s, doc, second, audience)?;
    Ok(json!({
        "brief":doc.brief, "delivery":"prepared_local",
        "first":gallery::picture(s,&a)?, "second":gallery::picture(s,&b)?,
        "instructions": "Confronta le immagini senza decidere quale preferire. Segui il percorso dell'occhio, la gerarchia e il gesto che risolve il compito. Se cambiano soprattutto finiture e posizione di un dettaglio, verifica se l'idea di fondo rimane la stessa. Indica cosa si vede in ciascuna, l'effetto sul compito e, in caso di convergenza, una nuova domanda che metta in discussione la premessa comune. Non dedurre il funzionamento da uno stato statico."
    }))
}

pub(super) fn record(s: &Store, doc: &mut Studio, a: Assessment) -> R<()> {
    require(a.first != a.second, "DIFFERENT_BOARDS_REQUIRED")?;
    require(
        line(&a.evidence) && line(&a.effect) && a.next_question.len() <= 4096,
        "INVALID_ASSESSMENT",
    )?;
    require(
        a.verdict != Verdict::Variant || line(&a.next_question),
        "ALTERNATIVE_QUESTION_REQUIRED",
    )?;
    for (id, hash) in [(&a.first, &a.first_sha256), (&a.second, &a.second_sha256)] {
        let v = view(s, doc, id, library::Audience::Local)?;
        require(&v.sha256 == hash, "CAPTURE_MISMATCH")?;
        s.read_blob(hash)?;
    }
    let previous = doc.contrasts.iter().position(|old| {
        (old.first == a.first && old.second == a.second)
            || (old.first == a.second && old.second == a.first)
    });
    if let Some(i) = previous {
        require(
            doc.contrasts[i].author != Author::User || a.author == Author::User,
            "USER_DECISION_PROTECTED",
        )?;
        doc.contrasts[i] = a;
    } else {
        doc.contrasts.push(a);
    }
    groups(&serde_json::to_value(doc)?)?;
    Ok(())
}

// A recorded and still bound human comparison proves that the two designs
// were inspected as distinct. It is not a vote for one or permission to build.
pub(super) fn distinct(doc: &Studio, a: &Board, b: &Board) -> bool {
    let (a_hash, b_hash) = (&a.frames["desktop"].sha256, &b.frames["desktop"].sha256);
    doc.contrasts.iter().any(|r| {
        r.author == Author::User
            && r.verdict == Verdict::Distinct
            && ((r.first == a.id
                && r.second == b.id
                && &r.first_sha256 == a_hash
                && &r.second_sha256 == b_hash)
                || (r.first == b.id
                    && r.second == a.id
                    && &r.first_sha256 == b_hash
                    && &r.second_sha256 == a_hash))
    })
}

// Connected variants stay together even when the comparisons were non-adjacent.
// Unreviewed studies are left separate and are not evidence of diversity.
pub(super) fn groups(doc: &Value) -> R<Vec<Vec<String>>> {
    let mut groups = Vec::new();
    for b in doc["boards"].as_array().ok_or("INVALID_BOARDS")? {
        groups.push(vec![id(b, "id")?.to_owned()]);
    }
    let reviews = doc["contrasts"].as_array().ok_or("INVALID_CONTRASTS")?;
    for a in reviews.iter().filter(|a| a["verdict"] == "variant") {
        let group_of = |key: &str| {
            groups
                .iter()
                .position(|g| g.iter().any(|b| a[key] == *b))
                .ok_or("UNKNOWN_BOARD")
        };
        let (i, j) = (group_of("first")?, group_of("second")?);
        if i != j {
            let more = groups.remove(i.max(j));
            groups[i.min(j)].extend(more);
        }
    }
    for a in reviews.iter().filter(|a| a["verdict"] == "distinct") {
        require(
            !groups
                .iter()
                .any(|g| g.iter().any(|b| a["first"] == *b) && g.iter().any(|b| a["second"] == *b)),
            "CONTRAST_CONFLICT",
        )?;
    }
    Ok(groups)
}
