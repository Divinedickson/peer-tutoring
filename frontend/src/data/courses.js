export const courses = [
  { id: 'calculus-ii', name: 'Calculus II', description: 'Integration, sequences, and series.', category: 'college', artIndex: 0, popular: true },
  { id: 'python', name: 'Python programming', description: 'Loops, functions, and help debugging your code.', category: 'skills', artIndex: 1, popular: true },
  { id: 'chemistry', name: 'General Chemistry', description: 'Reactions, mole calculations, and lab concepts.', category: 'college', artIndex: 2, popular: true },
  { id: 'physics-i', name: 'Physics I', description: 'Motion, forces, and energy.', category: 'college', artIndex: 5, popular: true },
  { id: 'academic-writing', name: 'Academic writing', description: 'Essays, arguments, and citations.', category: 'college', artIndex: 0, popular: true },
  { id: 'excel', name: 'Excel & data analysis', description: 'Formulas, spreadsheets, and making sense of data.', category: 'skills', artIndex: 1, popular: false },
  { id: 'biology', name: 'Introductory Biology', description: 'Cells, genetics, and how living systems work.', category: 'college', artIndex: 2, popular: false },
  { id: 'statistics', name: 'Introductory Statistics', description: 'Probability, distributions, and hypothesis testing.', category: 'college', artIndex: 0, popular: false },
  { id: 'psychology', name: 'Introduction to Psychology', description: 'Memory, behavior, and research methods.', category: 'college', artIndex: 0, popular: false },
  { id: 'microeconomics', name: 'Microeconomics', description: 'Supply, demand, and how markets work.', category: 'college', artIndex: 0, popular: false },
  { id: 'networking', name: 'Computer networking', description: 'Subnetting, routing, and network troubleshooting.', category: 'skills', artIndex: 3, popular: false },
  { id: 'sql', name: 'SQL & databases', description: 'Queries, joins, and relational data.', category: 'skills', artIndex: 4, popular: false },
  { id: 'web-development', name: 'Web development', description: 'HTML, CSS, JavaScript, and responsive layouts.', category: 'skills', artIndex: 1, popular: false },
]

export const popularCourses = courses.filter((course) => course.popular)
