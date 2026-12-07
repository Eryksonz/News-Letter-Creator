export interface SportsTeamEntry {
  name: string;
  league: string;
  aliases?: string[];
}

export const SPORTS_TEAMS_CATALOG: SportsTeamEntry[] = [
  // ================= NBA (30) =================
  { name: "Atlanta Hawks", league: "NBA", aliases: ["atl", "hawks"] },
  { name: "Boston Celtics", league: "NBA", aliases: ["bos", "celtics", "cs"] },
  { name: "Brooklyn Nets", league: "NBA", aliases: ["bkn", "nets"] },
  { name: "Charlotte Hornets", league: "NBA", aliases: ["cha", "hornets"] },
  { name: "Chicago Bulls", league: "NBA", aliases: ["chi", "bulls"] },
  { name: "Cleveland Cavaliers", league: "NBA", aliases: ["cle", "cavs", "cavaliers"] },
  { name: "Dallas Mavericks", league: "NBA", aliases: ["dal", "mavs", "mavericks"] },
  { name: "Denver Nuggets", league: "NBA", aliases: ["den", "nuggets"] },
  { name: "Detroit Pistons", league: "NBA", aliases: ["det", "pistons"] },
  { name: "Golden State Warriors", league: "NBA", aliases: ["gsw", "warriors", "dubs"] },
  { name: "Houston Rockets", league: "NBA", aliases: ["hou", "rockets"] },
  { name: "Indiana Pacers", league: "NBA", aliases: ["ind", "pacers"] },
  { name: "LA Clippers", league: "NBA", aliases: ["lac", "clippers", "los angeles clippers"] },
  { name: "Los Angeles Lakers", league: "NBA", aliases: ["lal", "lakers", "la lakers"] },
  { name: "Memphis Grizzlies", league: "NBA", aliases: ["mem", "grizzlies", "grizz"] },
  { name: "Miami Heat", league: "NBA", aliases: ["mia", "heat"] },
  { name: "Milwaukee Bucks", league: "NBA", aliases: ["mil", "bucks"] },
  { name: "Minnesota Timberwolves", league: "NBA", aliases: ["min", "wolves", "twolves", "timberwolves"] },
  { name: "New Orleans Pelicans", league: "NBA", aliases: ["nop", "pels", "pelicans"] },
  { name: "New York Knicks", league: "NBA", aliases: ["nyk", "knicks"] },
  { name: "Oklahoma City Thunder", league: "NBA", aliases: ["okc", "thunder"] },
  { name: "Orlando Magic", league: "NBA", aliases: ["orl", "magic"] },
  { name: "Philadelphia 76ers", league: "NBA", aliases: ["phi", "sixers", "76ers"] },
  { name: "Phoenix Suns", league: "NBA", aliases: ["phx", "suns"] },
  { name: "Portland Trail Blazers", league: "NBA", aliases: ["por", "blazers", "trail blazers"] },
  { name: "Sacramento Kings", league: "NBA", aliases: ["sac", "kings"] },
  { name: "San Antonio Spurs", league: "NBA", aliases: ["sas", "spurs"] },
  { name: "Toronto Raptors", league: "NBA", aliases: ["tor", "raptors"] },
  { name: "Utah Jazz", league: "NBA", aliases: ["uta", "jazz"] },
  { name: "Washington Wizards", league: "NBA", aliases: ["was", "wizards"] },

  // ================= NFL (32) =================
  { name: "Arizona Cardinals", league: "NFL", aliases: ["ari", "cards", "cardinals"] },
  { name: "Atlanta Falcons", league: "NFL", aliases: ["falcons"] },
  { name: "Baltimore Ravens", league: "NFL", aliases: ["bal", "ravens"] },
  { name: "Buffalo Bills", league: "NFL", aliases: ["buf", "bills"] },
  { name: "Carolina Panthers", league: "NFL", aliases: ["car", "panthers"] },
  { name: "Chicago Bears", league: "NFL", aliases: ["bears"] },
  { name: "Cincinnati Bengals", league: "NFL", aliases: ["cin", "bengals"] },
  { name: "Cleveland Browns", league: "NFL", aliases: ["browns"] },
  { name: "Dallas Cowboys", league: "NFL", aliases: ["cowboys"] },
  { name: "Denver Broncos", league: "NFL", aliases: ["broncos"] },
  { name: "Detroit Lions", league: "NFL", aliases: ["lions"] },
  { name: "Green Bay Packers", league: "NFL", aliases: ["gb", "packers", "pack"] },
  { name: "Houston Texans", league: "NFL", aliases: ["texans"] },
  { name: "Indianapolis Colts", league: "NFL", aliases: ["colts"] },
  { name: "Jacksonville Jaguars", league: "NFL", aliases: ["jax", "jags", "jaguars"] },
  { name: "Kansas City Chiefs", league: "NFL", aliases: ["kc", "chiefs"] },
  { name: "Las Vegas Raiders", league: "NFL", aliases: ["lv", "raiders"] },
  { name: "Los Angeles Chargers", league: "NFL", aliases: ["chargers", "la chargers"] },
  { name: "Los Angeles Rams", league: "NFL", aliases: ["rams", "la rams"] },
  { name: "Miami Dolphins", league: "NFL", aliases: ["dolphins", "fins"] },
  { name: "Minnesota Vikings", league: "NFL", aliases: ["vikings", "vikes"] },
  { name: "New England Patriots", league: "NFL", aliases: ["ne", "pats", "patriots"] },
  { name: "New Orleans Saints", league: "NFL", aliases: ["saints"] },
  { name: "New York Giants", league: "NFL", aliases: ["nyg", "giants"] },
  { name: "New York Jets", league: "NFL", aliases: ["nyj", "jets"] },
  { name: "Philadelphia Eagles", league: "NFL", aliases: ["eagles", "birds"] },
  { name: "Pittsburgh Steelers", league: "NFL", aliases: ["pit", "steelers"] },
  { name: "San Francisco 49ers", league: "NFL", aliases: ["sf", "49ers", "niners"] },
  { name: "Seattle Seahawks", league: "NFL", aliases: ["sea", "seahawks", "hawks"] },
  { name: "Tampa Bay Buccaneers", league: "NFL", aliases: ["tb", "bucs", "buccaneers"] },
  { name: "Tennessee Titans", league: "NFL", aliases: ["ten", "titans"] },
  { name: "Washington Commanders", league: "NFL", aliases: ["commanders"] },

  // ================= MLB (30) =================
  { name: "Arizona Diamondbacks", league: "MLB", aliases: ["dbacks", "diamondbacks"] },
  { name: "Athletics", league: "MLB", aliases: ["oakland athletics", "oakland as", "sacramento athletics"] },
  { name: "Atlanta Braves", league: "MLB", aliases: ["braves"] },
  { name: "Baltimore Orioles", league: "MLB", aliases: ["orioles", "os"] },
  { name: "Boston Red Sox", league: "MLB", aliases: ["red sox", "sox"] },
  { name: "Chicago Cubs", league: "MLB", aliases: ["cubs", "cubbies"] },
  { name: "Chicago White Sox", league: "MLB", aliases: ["white sox"] },
  { name: "Cincinnati Reds", league: "MLB", aliases: ["reds"] },
  { name: "Cleveland Guardians", league: "MLB", aliases: ["guardians"] },
  { name: "Colorado Rockies", league: "MLB", aliases: ["rockies"] },
  { name: "Detroit Tigers", league: "MLB", aliases: ["tigers"] },
  { name: "Houston Astros", league: "MLB", aliases: ["astros", "stros"] },
  { name: "Kansas City Royals", league: "MLB", aliases: ["royals"] },
  { name: "Los Angeles Angels", league: "MLB", aliases: ["angels", "la angels"] },
  { name: "Los Angeles Dodgers", league: "MLB", aliases: ["dodgers", "lad", "la dodgers"] },
  { name: "Miami Marlins", league: "MLB", aliases: ["marlins"] },
  { name: "Milwaukee Brewers", league: "MLB", aliases: ["brewers"] },
  { name: "Minnesota Twins", league: "MLB", aliases: ["twins"] },
  { name: "New York Mets", league: "MLB", aliases: ["nym", "mets"] },
  { name: "New York Yankees", league: "MLB", aliases: ["nyy", "yankees", "yanks"] },
  { name: "Philadelphia Phillies", league: "MLB", aliases: ["phillies", "phils"] },
  { name: "Pittsburgh Pirates", league: "MLB", aliases: ["pirates", "bucs"] },
  { name: "San Diego Padres", league: "MLB", aliases: ["padres"] },
  { name: "San Francisco Giants", league: "MLB", aliases: ["sf giants"] },
  { name: "Seattle Mariners", league: "MLB", aliases: ["mariners"] },
  { name: "St. Louis Cardinals", league: "MLB", aliases: ["st louis cardinals", "stl cardinals"] },
  { name: "Tampa Bay Rays", league: "MLB", aliases: ["rays"] },
  { name: "Texas Rangers", league: "MLB", aliases: ["tex rangers"] },
  { name: "Toronto Blue Jays", league: "MLB", aliases: ["blue jays", "jays"] },
  { name: "Washington Nationals", league: "MLB", aliases: ["nationals", "nats"] },

  // ================= NHL (32) =================
  { name: "Anaheim Ducks", league: "NHL", aliases: ["ducks"] },
  { name: "Boston Bruins", league: "NHL", aliases: ["bruins"] },
  { name: "Buffalo Sabres", league: "NHL", aliases: ["sabres"] },
  { name: "Calgary Flames", league: "NHL", aliases: ["flames"] },
  { name: "Carolina Hurricanes", league: "NHL", aliases: ["canes", "hurricanes"] },
  { name: "Chicago Blackhawks", league: "NHL", aliases: ["blackhawks"] },
  { name: "Colorado Avalanche", league: "NHL", aliases: ["avs", "avalanche"] },
  { name: "Columbus Blue Jackets", league: "NHL", aliases: ["blue jackets", "cbj"] },
  { name: "Dallas Stars", league: "NHL", aliases: ["stars"] },
  { name: "Detroit Red Wings", league: "NHL", aliases: ["red wings", "wings"] },
  { name: "Edmonton Oilers", league: "NHL", aliases: ["oilers"] },
  { name: "Florida Panthers", league: "NHL", aliases: ["fla panthers"] },
  { name: "Los Angeles Kings", league: "NHL", aliases: ["la kings"] },
  { name: "Minnesota Wild", league: "NHL", aliases: ["wild"] },
  { name: "Montreal Canadiens", league: "NHL", aliases: ["habs", "canadiens"] },
  { name: "Nashville Predators", league: "NHL", aliases: ["preds", "predators"] },
  { name: "New Jersey Devils", league: "NHL", aliases: ["devils"] },
  { name: "New York Islanders", league: "NHL", aliases: ["islanders", "isles"] },
  { name: "New York Rangers", league: "NHL", aliases: ["nyr", "ny rangers"] },
  { name: "Ottawa Senators", league: "NHL", aliases: ["sens", "senators"] },
  { name: "Philadelphia Flyers", league: "NHL", aliases: ["flyers"] },
  { name: "Pittsburgh Penguins", league: "NHL", aliases: ["pens", "penguins"] },
  { name: "San Jose Sharks", league: "NHL", aliases: ["sharks"] },
  { name: "Seattle Kraken", league: "NHL", aliases: ["kraken"] },
  { name: "St. Louis Blues", league: "NHL", aliases: ["st louis blues", "blues"] },
  { name: "Tampa Bay Lightning", league: "NHL", aliases: ["bolts", "lightning"] },
  { name: "Toronto Maple Leafs", league: "NHL", aliases: ["leafs", "maple leafs"] },
  { name: "Utah Hockey Club", league: "NHL", aliases: ["utah mammoth"] },
  { name: "Vancouver Canucks", league: "NHL", aliases: ["canucks"] },
  { name: "Vegas Golden Knights", league: "NHL", aliases: ["vgk", "golden knights", "knights"] },
  { name: "Washington Capitals", league: "NHL", aliases: ["caps", "capitals"] },
  { name: "Winnipeg Jets", league: "NHL", aliases: ["wpg jets"] },

  // ================= SOCCER (EPL, Europe, MLS) =================
  { name: "Arsenal", league: "EPL", aliases: ["gunners", "arsenal fc"] },
  { name: "Aston Villa", league: "EPL", aliases: ["villa"] },
  { name: "Chelsea", league: "EPL", aliases: ["chelsea fc"] },
  { name: "Liverpool", league: "EPL", aliases: ["liverpool fc", "lfc"] },
  { name: "Manchester City", league: "EPL", aliases: ["man city", "mcfc"] },
  { name: "Manchester United", league: "EPL", aliases: ["man united", "man utd", "mufc"] },
  { name: "Newcastle United", league: "EPL", aliases: ["newcastle"] },
  { name: "Tottenham Hotspur", league: "EPL", aliases: ["tottenham", "hotspur"] },
  { name: "Real Madrid", league: "La Liga", aliases: ["madrid"] },
  { name: "FC Barcelona", league: "La Liga", aliases: ["barcelona", "barca"] },
  { name: "Atletico Madrid", league: "La Liga", aliases: ["atleti"] },
  { name: "Bayern Munich", league: "Bundesliga", aliases: ["bayern"] },
  { name: "Borussia Dortmund", league: "Bundesliga", aliases: ["dortmund", "bvb"] },
  { name: "Paris Saint-Germain", league: "Ligue 1", aliases: ["psg"] },
  { name: "AC Milan", league: "Serie A", aliases: ["milan"] },
  { name: "Inter Milan", league: "Serie A", aliases: ["inter"] },
  { name: "Juventus", league: "Serie A", aliases: ["juve"] },
  { name: "Inter Miami CF", league: "MLS", aliases: ["inter miami"] },
  { name: "LAFC", league: "MLS", aliases: ["los angeles fc"] },
  { name: "LA Galaxy", league: "MLS", aliases: ["galaxy"] },
  { name: "Seattle Sounders", league: "MLS", aliases: ["sounders"] },
  { name: "Atlanta United", league: "MLS", aliases: ["atl united"] },
  { name: "New York City FC", league: "MLS", aliases: ["nycfc"] },

  // ================= WNBA =================
  { name: "Chicago Sky", league: "WNBA", aliases: ["sky"] },
  { name: "Connecticut Sun", league: "WNBA", aliases: ["sun"] },
  { name: "Dallas Wings", league: "WNBA", aliases: ["wings"] },
  { name: "Golden State Valkyries", league: "WNBA", aliases: ["valkyries"] },
  { name: "Indiana Fever", league: "WNBA", aliases: ["fever"] },
  { name: "Las Vegas Aces", league: "WNBA", aliases: ["aces"] },
  { name: "Los Angeles Sparks", league: "WNBA", aliases: ["sparks"] },
  { name: "Minnesota Lynx", league: "WNBA", aliases: ["lynx"] },
  { name: "New York Liberty", league: "WNBA", aliases: ["liberty"] },
  { name: "Phoenix Mercury", league: "WNBA", aliases: ["mercury"] },
  { name: "Seattle Storm", league: "WNBA", aliases: ["storm"] },
  { name: "Washington Mystics", league: "WNBA", aliases: ["mystics"] },

  // ================= FORMULA 1 =================
  { name: "Scuderia Ferrari", league: "F1", aliases: ["ferrari", "ferrari f1"] },
  { name: "Red Bull Racing", league: "F1", aliases: ["red bull", "red bull f1"] },
  { name: "Mercedes-AMG F1", league: "F1", aliases: ["mercedes f1"] },
  { name: "McLaren F1", league: "F1", aliases: ["mclaren"] },
  { name: "Aston Martin F1", league: "F1", aliases: ["aston martin"] },

  // ================= MAJOR NCAA PROGRAMS =================
  { name: "Alabama Crimson Tide", league: "NCAA", aliases: ["alabama", "bama", "crimson tide"] },
  { name: "Clemson Tigers", league: "NCAA", aliases: ["clemson"] },
  { name: "Duke Blue Devils", league: "NCAA", aliases: ["duke", "blue devils"] },
  { name: "Florida Gators", league: "NCAA", aliases: ["florida gators", "gators"] },
  { name: "Florida State Seminoles", league: "NCAA", aliases: ["fsu", "seminoles"] },
  { name: "Georgia Bulldogs", league: "NCAA", aliases: ["georgia", "uga", "bulldogs"] },
  { name: "Kansas Jayhawks", league: "NCAA", aliases: ["kansas", "jayhawks"] },
  { name: "Kentucky Wildcats", league: "NCAA", aliases: ["kentucky", "wildcats"] },
  { name: "LSU Tigers", league: "NCAA", aliases: ["lsu"] },
  { name: "Michigan Wolverines", league: "NCAA", aliases: ["michigan", "wolverines"] },
  { name: "North Carolina Tar Heels", league: "NCAA", aliases: ["unc", "tar heels"] },
  { name: "Notre Dame Fighting Irish", league: "NCAA", aliases: ["notre dame", "fighting irish"] },
  { name: "Ohio State Buckeyes", league: "NCAA", aliases: ["ohio state", "osu", "buckeyes"] },
  { name: "Oklahoma Sooners", league: "NCAA", aliases: ["oklahoma", "sooners"] },
  { name: "Oregon Ducks", league: "NCAA", aliases: ["oregon"] },
  { name: "Penn State Nittany Lions", league: "NCAA", aliases: ["penn state", "nittany lions"] },
  { name: "Tennessee Volunteers", league: "NCAA", aliases: ["tennessee vols", "volunteers"] },
  { name: "Texas A&M Aggies", league: "NCAA", aliases: ["texas am", "aggies"] },
  { name: "Texas Longhorns", league: "NCAA", aliases: ["texas", "longhorns"] },
  { name: "UConn Huskies", league: "NCAA", aliases: ["uconn", "huskies"] },
  { name: "USC Trojans", league: "NCAA", aliases: ["usc", "trojans"] },
  { name: "Villanova Wildcats", league: "NCAA", aliases: ["villanova", "nova"] },
];

function normalizeKey(input: string): string {
  return input
    .toLowerCase()
    .replace(/['’.]/g, "")
    .replace(/[^a-z0-9\s&-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Search verified sports teams for autocomplete. Returns empty array for
 * non-matching or gibberish queries.
 */
export function searchSportsTeams(
  query: string,
  excludeNames: string[] = [],
  limit = 6
): SportsTeamEntry[] {
  const q = normalizeKey(query);
  if (q.length < 2) return [];

  const excludeSet = new Set(excludeNames.map((n) => n.toLowerCase()));
  const scored: Array<{ entry: SportsTeamEntry; rank: number }> = [];

  for (const entry of SPORTS_TEAMS_CATALOG) {
    if (excludeSet.has(entry.name.toLowerCase())) continue;

    const nameNorm = normalizeKey(entry.name);
    const leagueNorm = entry.league.toLowerCase();
    const aliases = (entry.aliases || []).map(normalizeKey);

    let rank = 0;
    if (nameNorm === q || aliases.includes(q)) {
      rank = 100;
    } else if (nameNorm.startsWith(q) || aliases.some((a) => a.startsWith(q))) {
      rank = 80;
    } else if (
      nameNorm.split(" ").some((word) => word.startsWith(q)) ||
      nameNorm.includes(q)
    ) {
      rank = 60;
    } else if (leagueNorm === q) {
      rank = 40;
    }

    if (rank > 0) {
      scored.push({ entry, rank });
    }
  }

  scored.sort((a, b) => {
    if (b.rank !== a.rank) return b.rank - a.rank;
    return a.entry.name.localeCompare(b.entry.name);
  });

  return scored.slice(0, limit).map((s) => s.entry);
}

/**
 * Resolve a user-typed team string strictly against the verified catalog.
 * Returns null for unrecognized / nonsense inputs (e.g. "peepee poopoo").
 */
export function resolveSportsTeam(input: string): SportsTeamEntry | null {
  const q = normalizeKey(input);
  if (q.length < 2) return null;

  // 1. Exact canonical name match
  const exact = SPORTS_TEAMS_CATALOG.find((e) => normalizeKey(e.name) === q);
  if (exact) return exact;

  // 2. Exact unambiguous alias match (e.g. "lakers", "chiefs", "yankees", "psg")
  const aliasMatches = SPORTS_TEAMS_CATALOG.filter((e) =>
    (e.aliases || []).some((a) => normalizeKey(a) === q)
  );
  if (aliasMatches.length === 1) return aliasMatches[0];

  // 3. Single unambiguous search match when query is specific (>= 3 chars)
  if (q.length >= 3) {
    const matches = searchSportsTeams(q, [], 3);
    if (matches.length === 1) return matches[0];
  }

  return null;
}
