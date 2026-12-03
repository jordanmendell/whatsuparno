// Light-hearted touches for the bartender screen. Edit the lists freely: one line per entry.
// {name} = the person using the screen, {customer} = the customer's name (served toast only).
// Names come from the server settings BARTENDER_NAME (makes the drinks, default Hannah) and RUNNER_NAME (brings them, default Edo).
// The "Fun mode" button in the header switches all of this off, here and on the customer screen.
// Anything listed under people.<Name> replaces the general list for that person.
window.FUN = {
  titles: [
    'Creative Director of Cocktails', 'Head of Aesthetics', 'Spritz Stylist', 'Couturier of Cocktails',
    'Chief Spritz Officer', 'Queen of the Queue', 'Garnish Designer', 'Muse of the Moscow Mule',
  ],
  empty: [
    'The queue is empty. Time for a quick outfit check.',
    'Nobody is thirsty. The runway is closed.',
    'All quiet. Perfect moment to look effortlessly chic.',
    'No drinks waiting. Hydrate. Yes, you.',
    'Zero orders. Fashion week intermission.',
    'The queue is empty. Cue the dramatic lighting.',
    'Nothing to make. Strike a pose anyway.',
  ],
  making: [   // short labels for the pulsing badge
    'Styled to perfection', 'Fresh off the runway', 'Fitting in progress', 'Made with flair',
    'Being made, allegedly', 'Couture in progress',
  ],
  served: [   // pop up now and then after "Done, served"
    'Perfetto!', 'Runway-ready pour!', 'Serving looks AND drinks.', 'Iconic.', 'Che brava, {name}!',
    'Another one bites the dust!', 'Is there anything you cannot pour?', 'That pour was editorial.',
    'Bellissimo!', 'And the crowd goes wild.', 'One more for {customer}. Nailed it.',
  ],
  board: [    // scoreboard quip about the leading drink ({drink}); used only when Fun mode is on
    'The {drink} is winning.', '{drink} is running away with it.', 'Tonight belongs to the {drink}.', '{drink} takes the crown.',
  ],
  servedChance: 0.4,   // 0.4 = roughly two out of five served drinks
  people: {
    Edo: {
      titles: [
        'Chief of Hydration', 'Attending Physician of Spritz', 'Head of Cocktail Medicine', 'Surgeon General of the Bar',
        'Dr. Delivery', 'Specialist in Thirst Relief', 'Head of Drinks Triage',
      ],
      empty: [
        'The waiting room is empty. Time for rounds.',
        'No patients. Check your own pulse for fun.',
        'Nobody is thirsty. Doctor is out of the office.',
        'The queue is empty. Wash your hands anyway.',
        'All quiet on the ward.',
      ],
      making: [
        'Prep in progress', 'Scrubbing in', 'Operating now', 'Treatment underway',
        'Doctor-approved', 'Being made, allegedly',
      ],
      served: [
        'Prescription filled for {customer}!', "Doctor's orders: drink up.", 'Thirst treated successfully.',
        'The patient will live.', 'Surgery went perfectly.', 'Delivery time, doctor!',
        'Rx ready for {customer}.', 'Another happy patient.',
      ],
    },
  },
};
