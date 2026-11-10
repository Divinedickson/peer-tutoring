// Demo sessions stay relative to the viewer's current day and local time.
// The backend will provide real UTC startsAt timestamps instead.
function previewStartsAt(dayOffset, hour, minute = 0) {
  const date = new Date()
  date.setDate(date.getDate() + dayOffset)
  date.setHours(hour, minute, 0, 0)
  return date.toISOString()
}

// Sample data for the interface while the tutor API is being developed.
// Learning levels describe support for each tutor's course offering.
export const tutors = [
  {
    universityId: 'wpu', academicYear: 'sophomore', levels: ['beginner', 'intermediate'], languages: ['en', 'es'],
    id: 'aisha', name: 'Aisha Patel', initials: 'AP', role: 'Sophomore · Biology',
    courseId: 'biology', supportsCollegeLessons: true, approved: true,
    bio: 'Make sense of cells, genetics, and lab concepts with diagrams and guided practice.',
    rating: 4.8, reviewCount: 14,
    topics: ['biology', 'cells', 'genetics', 'lab', 'photosynthesis'],
    sessions: [
      { id: 'aisha-tomorrow', startsAt: previewStartsAt(1, 9), duration: 30, format: 'One-on-one', availableSeats: 1 },
      { id: 'aisha-later', startsAt: previewStartsAt(2, 10), duration: 60, format: 'Group', availableSeats: 4 },
    ],
  },
  {
    universityId: null, academicYear: null, levels: ['beginner', 'intermediate', 'advanced'], languages: ['en', 'fr'],
    id: 'liam', name: 'Liam Carter', initials: 'LC', role: 'Networking tutor',
    courseId: 'networking', supportsCollegeLessons: false, approved: true,
    bio: 'Work through subnetting, routing, and configuration problems in your own network lab.',
    rating: 4.9, reviewCount: 26,
    topics: ['networking', 'subnetting', 'routing', 'ospf', 'vlan', 'configuration', 'troubleshooting'],
    sessions: [
      { id: 'liam-today', startsAt: previewStartsAt(0, 18, 30), duration: 30, format: 'One-on-one', availableSeats: 1 },
      { id: 'liam-tomorrow', startsAt: previewStartsAt(1, 10), duration: 60, format: 'Group', availableSeats: 5 },
    ],
  },
  {
    universityId: 'rutgers', academicYear: 'senior', levels: ['beginner', 'intermediate', 'advanced'], languages: ['en', 'fr'],
    id: 'marcus', name: 'Marcus Reed', initials: 'MR', role: 'Senior · Statistics',
    courseId: 'statistics', supportsCollegeLessons: true, approved: true,
    bio: 'Build confidence with probability, hypothesis testing, and interpreting your class data.',
    rating: 4.6, reviewCount: 11,
    topics: ['statistics', 'probability', 'hypothesis testing', 'distributions', 'data'],
    sessions: [
      { id: 'marcus-today', startsAt: previewStartsAt(0, 19), duration: 60, format: 'Group', availableSeats: 4 },
      { id: 'marcus-tomorrow', startsAt: previewStartsAt(1, 11), duration: 90, format: 'Group', availableSeats: 3 },
    ],
  },
  {
    universityId: 'rutgers', academicYear: 'junior', levels: ['beginner', 'intermediate'], languages: ['en', 'es'],
    id: 'grace', name: 'Grace Wilson', initials: 'GW', role: 'Junior · Psychology',
    courseId: 'psychology', supportsCollegeLessons: true, approved: true,
    bio: 'Connect psychology theories to everyday examples and prepare for your next class discussion.',
    rating: 4.7, reviewCount: 9,
    topics: ['psychology', 'memory', 'behavior', 'research methods', 'development'],
    sessions: [
      { id: 'grace-tomorrow', startsAt: previewStartsAt(1, 13), duration: 60, format: 'One-on-one', availableSeats: 1 },
      { id: 'grace-later', startsAt: previewStartsAt(3, 9, 30), duration: 45, format: 'Group', availableSeats: 3 },
    ],
  },
  {
    universityId: null, academicYear: null, levels: ['beginner', 'intermediate'], languages: ['en', 'es'],
    id: 'elena', name: 'Elena Rivera', initials: 'ER', role: 'Web development tutor',
    courseId: 'web-development', supportsCollegeLessons: false, approved: true,
    bio: 'Get hands-on help with HTML, CSS, JavaScript, and making your own pages responsive.',
    rating: 4.9, reviewCount: 22,
    topics: ['web development', 'html', 'css', 'javascript', 'responsive design', 'debugging'],
    sessions: [
      { id: 'elena-today', startsAt: previewStartsAt(0, 20), duration: 45, format: 'One-on-one', availableSeats: 1 },
      { id: 'elena-tomorrow', startsAt: previewStartsAt(1, 14), duration: 90, format: 'Group', availableSeats: 3 },
    ],
  },
  {
    universityId: 'montclair', academicYear: 'sophomore', levels: ['beginner', 'intermediate'], languages: ['en', 'zh'],
    id: 'noah', name: 'Noah Kim', initials: 'NK', role: 'Sophomore · Economics',
    courseId: 'microeconomics', supportsCollegeLessons: true, approved: true,
    bio: 'Work through supply and demand, elasticity, and market diagrams at a comfortable pace.',
    rating: 4.2, reviewCount: 8,
    topics: ['economics', 'microeconomics', 'supply and demand', 'elasticity', 'markets'],
    sessions: [
      { id: 'noah-tomorrow', startsAt: previewStartsAt(1, 11), duration: 45, format: 'Group', availableSeats: 4 },
      { id: 'noah-later', startsAt: previewStartsAt(2, 17, 30), duration: 30, format: 'One-on-one', availableSeats: 1 },
    ],
  },
  {
    universityId: 'wpu', academicYear: 'senior', levels: ['beginner', 'intermediate', 'advanced'], languages: ['en', 'fr'],
    id: 'samira', name: 'Samira Hassan', initials: 'SH', role: 'Senior · Information Systems',
    courseId: 'sql', supportsCollegeLessons: true, approved: false,
    bio: 'Understand joins, organize relational data, and troubleshoot queries for classes or projects.',
    rating: null, reviewCount: 0,
    topics: ['sql', 'databases', 'queries', 'joins', 'relational data', 'normalization'],
    sessions: [
      { id: 'samira-tomorrow', startsAt: previewStartsAt(1, 8), duration: 45, format: 'One-on-one', availableSeats: 1 },
      { id: 'samira-later', startsAt: previewStartsAt(2, 19), duration: 90, format: 'Group', availableSeats: 4 },
    ],
  },
  {
    universityId: 'wpu', academicYear: 'senior', levels: ['intermediate', 'advanced'], languages: ['en'],
    id: 'priya', name: 'Priya Shah', initials: 'PS', role: 'Senior · Mathematics',
    courseId: 'calculus-ii', supportsCollegeLessons: true, approved: true,
    bio: 'Explore integration techniques and series through worked examples and guided problem solving.',
    rating: 4.9, reviewCount: 19,
    topics: ['calculus', 'integration', 'series', 'sequences', 'math'],
    sessions: [
      { id: 'priya-today', startsAt: previewStartsAt(0, 18), duration: 90, format: 'Group', availableSeats: 4 },
      { id: 'priya-tomorrow', startsAt: previewStartsAt(1, 10, 30), duration: 60, format: 'One-on-one', availableSeats: 1 },
    ],
  },
  {
    universityId: 'rutgers', academicYear: 'sophomore', levels: ['beginner'], languages: ['en', 'fr'],
    id: 'alex', name: 'Alex Morgan', initials: 'AM', role: 'Sophomore · Computer Science',
    courseId: 'python', supportsCollegeLessons: true, approved: true,
    bio: 'A friendly starting point for Python lessons, loops, functions, and reading error messages.',
    rating: 4.3, reviewCount: 7,
    topics: ['python', 'programming', 'loops', 'functions', 'debugging', 'code'],
    sessions: [
      { id: 'alex-tomorrow', startsAt: previewStartsAt(1, 10, 30), duration: 30, format: 'One-on-one', availableSeats: 1 },
      { id: 'alex-later', startsAt: previewStartsAt(2, 16), duration: 45, format: 'Group', availableSeats: 4 },
    ],
  },
  {
    universityId: 'wpu', academicYear: 'sophomore', levels: ['beginner', 'intermediate'], languages: ['en'],
    id: 'ben', name: 'Ben Thompson', initials: 'BT', role: 'Sophomore · Chemistry',
    courseId: 'chemistry', supportsCollegeLessons: true, approved: true,
    bio: 'Practice balancing equations, mole calculations, and the chemistry concepts from your lectures.',
    rating: 3.9, reviewCount: 6,
    topics: ['chemistry', 'equations', 'moles', 'reactions', 'stoichiometry'],
    sessions: [
      { id: 'ben-today', startsAt: previewStartsAt(0, 19, 30), duration: 45, format: 'Group', availableSeats: 4 },
      { id: 'ben-tomorrow', startsAt: previewStartsAt(1, 11, 30), duration: 30, format: 'One-on-one', availableSeats: 1 },
    ],
  },
  {
    universityId: 'montclair', academicYear: 'junior', levels: ['beginner', 'intermediate'], languages: ['en', 'es'],
    id: 'nia', name: 'Nia Robinson', initials: 'NR', role: 'Junior · Physics',
    courseId: 'physics-i', supportsCollegeLessons: true, approved: true,
    bio: 'Build a clear picture of motion, forces, and energy before working through the equations.',
    rating: 4.6, reviewCount: 10,
    topics: ['physics', 'motion', 'forces', 'energy', 'mechanics'],
    sessions: [
      { id: 'nia-tomorrow', startsAt: previewStartsAt(1, 9, 30), duration: 60, format: 'Group', availableSeats: 3 },
      { id: 'nia-later', startsAt: previewStartsAt(3, 18, 30), duration: 45, format: 'One-on-one', availableSeats: 1 },
    ],
  },
  {
    universityId: 'rutgers', academicYear: 'sophomore', levels: ['beginner', 'intermediate', 'advanced'], languages: ['en', 'zh'],
    id: 'oliver', name: 'Oliver Park', initials: 'OP', role: 'Sophomore · English',
    courseId: 'academic-writing', supportsCollegeLessons: true, approved: true,
    bio: 'Plan essays, strengthen paragraphs, and improve citations while keeping the writing your own.',
    rating: 4.8, reviewCount: 13,
    topics: ['writing', 'essays', 'paragraphs', 'citations', 'research', 'english'],
    sessions: [
      { id: 'oliver-tomorrow', startsAt: previewStartsAt(1, 10), duration: 30, format: 'One-on-one', availableSeats: 1 },
      { id: 'oliver-later', startsAt: previewStartsAt(2, 14), duration: 60, format: 'Group', availableSeats: 4 },
    ],
  },
  {
    universityId: 'rutgers', academicYear: 'junior', levels: ['beginner', 'intermediate', 'advanced'], languages: ['en', 'zh'],
    id: 'maya', name: 'Maya Chen', initials: 'MC', role: 'Junior · Mathematics',
    courseId: 'calculus-ii', supportsCollegeLessons: true, approved: true,
    bio: 'Patient explanations for college lessons, practice questions, and exam revision.',
    rating: 4.9, reviewCount: 24,
    topics: ['integration', 'sequences', 'series', 'calculus', 'math'],
    sessions: [
      { id: 'maya-today', startsAt: previewStartsAt(0, 16), duration: 60, format: 'One-on-one', availableSeats: 1 },
      { id: 'maya-friday', startsAt: previewStartsAt(2, 16), duration: 60, format: 'One-on-one', availableSeats: 1 },
    ],
  },
  {
    universityId: 'wpu', academicYear: 'senior', levels: ['beginner', 'intermediate'], languages: ['en'],
    id: 'jordan', name: 'Jordan Williams', initials: 'JW', role: 'Senior · Computer Science',
    courseId: 'python', supportsCollegeLessons: true, approved: true,
    bio: 'Support for programming lessons, tricky concepts, and debugging your own code.',
    rating: 4.8, reviewCount: 18,
    topics: ['python', 'programming', 'debugging', 'loops', 'code'],
    sessions: [
      { id: 'jordan-today', startsAt: previewStartsAt(0, 17, 30), duration: 60, format: 'One-on-one', availableSeats: 1 },
      { id: 'jordan-friday', startsAt: previewStartsAt(2, 17, 30), duration: 60, format: 'One-on-one', availableSeats: 1 },
    ],
  },
  {
    universityId: 'montclair', academicYear: 'junior', levels: ['beginner', 'intermediate'], languages: ['en', 'es'],
    id: 'sofia', name: 'Sofia Martinez', initials: 'SM', role: 'Junior · Chemistry',
    courseId: 'chemistry', supportsCollegeLessons: true, approved: true,
    bio: 'Bring your class notes and questions. We’ll build understanding step by step.',
    rating: 4.9, reviewCount: 31,
    topics: ['chemistry', 'reactions', 'lab', 'stoichiometry'],
    sessions: [
      { id: 'sofia-tomorrow', startsAt: previewStartsAt(1, 15), duration: 60, format: 'Group', availableSeats: 3 },
      { id: 'sofia-friday', startsAt: previewStartsAt(2, 15), duration: 60, format: 'Group', availableSeats: 2 },
    ],
  },
  {
    universityId: 'wpu', academicYear: 'senior', levels: ['intermediate', 'advanced'], languages: ['en', 'fr'],
    id: 'daniel', name: 'Daniel Brooks', initials: 'DB', role: 'Senior · Physics',
    courseId: 'physics-i', supportsCollegeLessons: true, approved: true,
    bio: 'Turn formulas into understanding through college lessons and guided practice.',
    rating: 4.7, reviewCount: 12,
    topics: ['physics', 'mechanics', 'forces', 'energy'],
    sessions: [
      { id: 'daniel-tomorrow', startsAt: previewStartsAt(1, 18), duration: 90, format: 'Group', availableSeats: 2 },
      { id: 'daniel-friday', startsAt: previewStartsAt(2, 18), duration: 60, format: 'Group', availableSeats: 4 },
    ],
  },
  {
    universityId: null, academicYear: null, levels: ['beginner', 'intermediate', 'advanced'], languages: ['en', 'es'],
    id: 'leah', name: 'Leah Thompson', initials: 'LT', role: 'Data analysis tutor',
    courseId: 'excel', supportsCollegeLessons: false, approved: true,
    bio: 'Untangle a formula, clean a dataset, or work through a spreadsheet problem.',
    rating: 4.9, reviewCount: 16,
    topics: ['excel', 'spreadsheets', 'formulas', 'data', 'analysis'],
    sessions: [
      { id: 'leah-tomorrow', startsAt: previewStartsAt(1, 14), duration: 45, format: 'One-on-one', availableSeats: 1 },
      { id: 'leah-friday', startsAt: previewStartsAt(2, 14), duration: 45, format: 'One-on-one', availableSeats: 1 },
    ],
  },
  {
    universityId: 'rutgers', academicYear: 'senior', levels: ['beginner', 'intermediate'], languages: ['en', 'fr'],
    id: 'amara', name: 'Amara Okafor', initials: 'AO', role: 'Senior · English',
    courseId: 'academic-writing', supportsCollegeLessons: true, approved: true,
    bio: 'Develop your ideas, organize an argument, and revise your own writing with confidence.',
    rating: null, reviewCount: 0,
    topics: ['writing', 'essays', 'research', 'structure', 'english'],
    sessions: [
      { id: 'amara-tomorrow', startsAt: previewStartsAt(1, 16, 30), duration: 45, format: 'One-on-one', availableSeats: 1 },
      { id: 'amara-friday', startsAt: previewStartsAt(2, 16, 30), duration: 45, format: 'One-on-one', availableSeats: 1 },
    ],
  },
]
