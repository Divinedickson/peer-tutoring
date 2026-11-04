// Sample data for the interface while the tutor API is being developed.
export const tutors = [
  {
    id: 'maya', name: 'Maya Chen', initials: 'MC', role: 'Junior · Mathematics',
    courseId: 'calculus-ii', supportsCollegeLessons: true, approved: true,
    bio: 'Patient explanations for college lessons, practice questions, and exam revision.',
    rating: 4.9, reviewCount: 24,
    topics: ['integration', 'sequences', 'series', 'calculus', 'math'],
    sessions: [
      { id: 'maya-today', day: 'Today', time: '4:00 PM', duration: 60, format: 'One-on-one', availableSeats: 1 },
      { id: 'maya-friday', day: 'Fri, Nov 6', time: '4:00 PM', duration: 60, format: 'One-on-one', availableSeats: 1 },
    ],
  },
  {
    id: 'jordan', name: 'Jordan Williams', initials: 'JW', role: 'Senior · Computer Science',
    courseId: 'python', supportsCollegeLessons: true, approved: true,
    bio: 'Support for programming lessons, tricky concepts, and debugging your own code.',
    rating: 4.8, reviewCount: 18,
    topics: ['python', 'programming', 'debugging', 'loops', 'code'],
    sessions: [
      { id: 'jordan-today', day: 'Today', time: '5:30 PM', duration: 60, format: 'One-on-one', availableSeats: 1 },
      { id: 'jordan-friday', day: 'Fri, Nov 6', time: '5:30 PM', duration: 60, format: 'One-on-one', availableSeats: 1 },
    ],
  },
  {
    id: 'sofia', name: 'Sofia Martinez', initials: 'SM', role: 'Junior · Chemistry',
    courseId: 'chemistry', supportsCollegeLessons: true, approved: true,
    bio: 'Bring your class notes and questions. We’ll build understanding step by step.',
    rating: 4.9, reviewCount: 31,
    topics: ['chemistry', 'reactions', 'lab', 'stoichiometry'],
    sessions: [
      { id: 'sofia-tomorrow', day: 'Tomorrow', time: '3:00 PM', duration: 60, format: 'Group', availableSeats: 3 },
      { id: 'sofia-friday', day: 'Fri, Nov 6', time: '3:00 PM', duration: 60, format: 'Group', availableSeats: 2 },
    ],
  },
  {
    id: 'daniel', name: 'Daniel Brooks', initials: 'DB', role: 'Senior · Physics',
    courseId: 'physics-i', supportsCollegeLessons: true, approved: true,
    bio: 'Turn formulas into understanding through college lessons and guided practice.',
    rating: 4.7, reviewCount: 12,
    topics: ['physics', 'mechanics', 'forces', 'energy'],
    sessions: [
      { id: 'daniel-tomorrow', day: 'Tomorrow', time: '6:00 PM', duration: 90, format: 'Group', availableSeats: 2 },
      { id: 'daniel-friday', day: 'Fri, Nov 6', time: '6:00 PM', duration: 60, format: 'Group', availableSeats: 4 },
    ],
  },
  {
    id: 'leah', name: 'Leah Thompson', initials: 'LT', role: 'Data analysis tutor',
    courseId: 'excel', supportsCollegeLessons: false, approved: true,
    bio: 'Untangle a formula, clean a dataset, or work through a spreadsheet problem.',
    rating: 4.9, reviewCount: 16,
    topics: ['excel', 'spreadsheets', 'formulas', 'data', 'analysis'],
    sessions: [
      { id: 'leah-tomorrow', day: 'Tomorrow', time: '2:00 PM', duration: 45, format: 'One-on-one', availableSeats: 1 },
      { id: 'leah-friday', day: 'Fri, Nov 6', time: '2:00 PM', duration: 45, format: 'One-on-one', availableSeats: 1 },
    ],
  },
  {
    id: 'amara', name: 'Amara Okafor', initials: 'AO', role: 'Senior · English',
    courseId: 'academic-writing', supportsCollegeLessons: true, approved: true,
    bio: 'Develop your ideas, organize an argument, and revise your own writing with confidence.',
    rating: null, reviewCount: 0,
    topics: ['writing', 'essays', 'research', 'structure', 'english'],
    sessions: [
      { id: 'amara-tomorrow', day: 'Tomorrow', time: '4:30 PM', duration: 45, format: 'One-on-one', availableSeats: 1 },
      { id: 'amara-friday', day: 'Fri, Nov 6', time: '4:30 PM', duration: 45, format: 'One-on-one', availableSeats: 1 },
    ],
  },
]
