# Learning map profile concept

An interactive StudyCircle profile preview using sample learning entries in Python,
Calculus and Academic Writing. Topics are grouped by subject and show one of three
stages: Working on, Practised or Showcased.

## Open the preview

Open `preview.html` in Chrome, Edge or another modern browser. No development
server or package installation is needed.

- Select a topic to see its learning goal and practice note or showcase example.
- Select **Feature on profile** on a showcased topic to add it to the preview's
  profile highlights. Select it again to remove the highlight.
- Resize the browser to see the map become compact subject groups on a phone.
- The preview follows the browser's light or dark appearance.

## Files

- `preview.html`: standalone browser preview with its embedded rendering support.
- `studycircle-learning-map.html`: editable HTML, CSS and JavaScript fragment used
  to create the preview. Changes to this source require regenerating the preview.

## Scope

This is an archived design concept, separate from the active React app. All names,
learning records and showcase examples are sample data. Preview interactions do
not update student accounts or call the Django backend. Topic stages represent
learning activity and student-selected work, not verified mastery or tutor approval.

Before integrating this design, agree on how students create learning records,
what evidence accompanies a showcase and who can see each item. Add the agreed
API requirements to `../../backend-handoff.md` when frontend integration begins.
