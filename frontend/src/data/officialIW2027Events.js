/**
 * Bundled Official Innovation Week 2027 Events Catalog (24 events)
 * Used as a seamless fallback when the backend `/api/iw2027` endpoint is unavailable
 * (e.g. static Firebase Hosting deployment without a mounted backend API rewrite).
 * Mirrors `functions/seed/officialIW2027Events.js` exactly.
 */

export const OFFICIAL_IW2027_OPENING_CONFIG = {
  openingDate: '2027-03-15',
  openingTime: '09:00',
  timeZone: 'Asia/Kolkata',
  isoTarget: '2027-03-15T09:00:00+05:30'
};

const RAW_OFFICIAL_EVENTS = [
  {
    order: 1,
    name: 'InnoHack 3.0',
    category: 'Competitions',
    description: 'The flagship hackathon. Build a working prototype in a team and demo it to the judges.',
    highlights: [
      'Form a team or find one at kickoff',
      'Build a working prototype, not a slide deck',
      'Demo to the judges on the final day'
    ]
  },
  {
    order: 2,
    name: 'HCC Fireside Chat',
    category: 'Talks & showcases',
    description: 'A fireside chat. Speakers will be announced closer to the week.'
  },
  {
    order: 3,
    name: 'Viksit Bharat 2047',
    category: 'Competitions',
    description: 'A competition for ideas that help build a developed India by 2047. Format to be announced.'
  },
  {
    order: 4,
    name: 'Bug Bounty',
    category: 'Competitions',
    description: 'Hunt for real bugs, report them properly and score points for every valid find.'
  },
  {
    order: 5,
    name: 'Startup IQ',
    category: 'Competitions',
    description: 'A quiz on startups, founders and the business of building things.'
  },
  {
    order: 6,
    name: 'Digital Marketing Workshop',
    category: 'Workshops',
    description: 'How startups get noticed online: content, social and growth basics.'
  },
  {
    order: 7,
    name: 'IP Clinic',
    category: 'Startups & ideas',
    description: 'Bring your idea and get guidance on patents, copyright and protecting your work.'
  },
  {
    order: 8,
    name: 'Startup Expo',
    category: 'Startups & ideas',
    description: 'Startups show what they are building. Walk the floor, try products and meet the founders.'
  },
  {
    order: 9,
    name: 'Action Plan',
    category: 'Startups & ideas',
    description: 'Details will be announced closer to the week.'
  },
  {
    order: 10,
    name: 'SBC Workshop',
    category: 'Workshops',
    description: 'Build small hardware projects on single-board computers like the Raspberry Pi.'
  },
  {
    order: 11,
    name: 'Innovation Showcase',
    category: 'Talks & showcases',
    description: 'Student and research innovations on show. See what is being built and meet the people behind it.'
  },
  {
    order: 12,
    name: 'Business Model Competition (BMC)',
    category: 'Startups & ideas',
    description: 'Map the business behind your idea, from customers to revenue, and put it in front of the judges.'
  },
  {
    order: 13,
    name: 'AR/VR Workshop',
    category: 'Workshops',
    description: 'A hands-on introduction to building augmented and virtual reality experiences.'
  },
  {
    order: 14,
    name: 'Drone Workshop',
    category: 'Workshops',
    description: 'Learn how drones are built and controlled, hands-on.'
  },
  {
    order: 15,
    name: 'Spotlight – A Talk Session',
    category: 'Talks & showcases',
    description: 'A talk session. Speakers will be announced closer to the week.'
  },
  {
    order: 16,
    name: 'Capture the Flag',
    category: 'Competitions',
    description: 'A cybersecurity contest. Solve security challenges to capture hidden flags and climb the scoreboard.'
  },
  {
    order: 17,
    name: 'Startup / Design Thinking Workshop',
    category: 'Workshops',
    description: 'A practical method for understanding users and solving the right problem, applied to startup ideas.'
  },
  {
    order: 18,
    name: '3D Design Workshop',
    category: 'Workshops',
    description: 'A hands-on session on 3D design and making.'
  },
  {
    order: 19,
    name: 'Startup Brandstorm',
    category: 'Startups & ideas',
    description: 'Build a brand for a startup: name, story and identity, against the clock.'
  },
  {
    order: 20,
    name: 'The Conglomerate Trade & Pitch Challenge',
    category: 'Startups & ideas',
    description: 'A trade and pitch challenge. Trade, negotiate and pitch your way to the top. Format to be announced.'
  },
  {
    order: 21,
    name: 'Tech Talk',
    category: 'Talks & showcases',
    description: 'A talk on the technology shaping what comes next. Speakers will be announced closer to the week.'
  },
  {
    order: 22,
    name: 'Prompt.jam()',
    category: 'Competitions',
    description: 'The game development competition. Get the theme, build a playable game against the clock and let the judges play it.'
  },
  {
    order: 23,
    name: 'Automate with Intelligence',
    category: 'Workshops',
    description: 'Hands-on AI-powered automation with n8n: connect AI models to the tools you already use and build a workflow that runs on its own.',
    highlights: [
      'Build an AI-powered workflow in n8n, live',
      'Agents, tools and triggers, explained by doing',
      'Bring a laptop'
    ]
  },
  {
    order: 24,
    name: 'FDE Workshop',
    category: 'Workshops',
    description: 'Details will be announced closer to the week.'
  }
];

export const OFFICIAL_IW2027_EVENTS = RAW_OFFICIAL_EVENTS.map((item) => {
  const pad = String(item.order).padStart(2, '0');
  const eventId = `iw_ev_official_${pad}`;
  const sessionId = `iw_sess_official_${pad}`;
  return {
    id: eventId,
    order: item.order,
    name: item.name,
    description: item.description,
    highlights: Array.isArray(item.highlights) ? item.highlights : [],
    posterUrl: `/iw2027-events/${pad}.webp`,
    category: item.category,
    status: 'Upcoming',
    capacity: null,
    scanningEnabled: true,
    primaryDate: '',
    primaryStartTime: 'Time TBA',
    primaryEndTime: '',
    primaryVenue: 'VIT Vellore',
    sessions: [
      {
        id: sessionId,
        eventId,
        label: '15–19 Mar 2027 · Dates TBA',
        date: '',
        dayNumber: 1,
        startTime: 'Time TBA',
        endTime: '',
        venue: 'VIT Vellore',
        scanningEnabled: true
      }
    ]
  };
});
