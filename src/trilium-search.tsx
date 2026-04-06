import { Action, ActionPanel, Icon, List, Detail, Form, open, closeMainWindow, getPreferenceValues, showToast, Toast, useNavigation } from "@vicinae/api";
import { useState, useCallback, useEffect } from "react";

const DEFAULT_URL = "https://n.sbmrz.de";

interface Note {
  noteId: string;
  title: string;
  type: string;
  mime?: string;
  attributes?: Array<{ name: string; value: string }>;
}

interface SearchResponse {
  results: Note[];
}

interface Preferences {
  instanceUrl?: string;
  apiToken?: string;
}

export default function TriliumSearch() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const prefs = getPreferenceValues<Preferences>();
  const { push } = useNavigation();

  const searchNotes = useCallback(async (query: string) => {
    if (!query.trim()) {
      setNotes([]);
      setError(null);
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const headers: Record<string, string> = {};
      if (prefs.apiToken) {
        headers["Authorization"] = prefs.apiToken;
      }

      const response = await fetch(
        `${prefs.instanceUrl || DEFAULT_URL}/etapi/notes?search=${encodeURIComponent(query)}`,
        { headers }
      );

      if (!response.ok) {
        if (response.status === 401) {
          throw new Error("Not authenticated - configure your API token");
        }
        throw new Error(`HTTP ${response.status}`);
      }

      const data: SearchResponse = await response.json();
      setNotes(data.results || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
      showToast({ title: "Failed to search notes" });
    } finally {
      setIsLoading(false);
    }
  }, [prefs.apiToken]);

  const handleSearch = (text: string) => {
    if (!text.trim()) {
      setNotes([]);
      return;
    }
    searchNotes(text);
  };

  return (
    <List
      searchBarPlaceholder="Search trilium notes..."
      onSearchTextChange={handleSearch}
      throttle
      isLoading={isLoading}
      actions={
        <ActionPanel>
          <Action
            title="New Note"
            icon={Icon.Plus}
            onAction={() => push(<NewNoteForm prefs={prefs} />)}
          />
        </ActionPanel>
      }
    >
      {error ? (
        <List.Section title="Error">
          <List.Item
            title="Search failed"
            subtitle={error}
            icon={Icon.Exclamationmark}
          />
        </List.Section>
      ) : notes.length === 0 ? (
        <List.Section title="Notes">
          <List.Item
            title="Press enter to create new note..."
            subtitle="Or type to search existing notes"
            icon={Icon.Pencil}
          />
        </List.Section>
      ) : (
        <List.Section title={`${notes.length} note${notes.length !== 1 ? "s" : ""}`}>
          {notes.map((note) => (
            <List.Item
              key={note.noteId}
              title={note.title || "Untitled"}
              subtitle={note.type}
              icon={getIconForType(note.type)}
              actions={
                <ActionPanel>
                  <Action
                    title="View Content"
                    icon={Icon.Eye}
                    onAction={() => push(<NoteContent note={note} prefs={prefs} />)}
                  />
                  <Action
                    title="Open in Browser"
                    icon={Icon.Globe01}
                    onAction={() => {
                      open(`${prefs.instanceUrl || DEFAULT_URL}?noteId=${note.noteId}#/root`);
                      closeMainWindow();
                    }}
                  />
                </ActionPanel>
              }
            />
          ))}
        </List.Section>
      )}
    </List>
  );
}

function NoteContent({ note, prefs }: { note: Note; prefs: Preferences }) {
  const [content, setContent] = useState<string | null>(null);
  const [childNotes, setChildNotes] = useState<Note[]>([]);
  const [imageNotes, setImageNotes] = useState<Array<{ attachmentId: string; title: string; dataUrl: string }>>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { pop, push } = useNavigation();

  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const headers: Record<string, string> = {};
      if (prefs.apiToken) {
        headers["Authorization"] = prefs.apiToken;
      }

        const [contentRes, noteRes, attachmentsRes] = await Promise.all([
          fetch(`${prefs.instanceUrl || DEFAULT_URL}/etapi/notes/${note.noteId}/content`, { headers }),
          fetch(`${prefs.instanceUrl || DEFAULT_URL}/etapi/notes/${note.noteId}`, { headers }),
          fetch(`${prefs.instanceUrl || DEFAULT_URL}/etapi/notes/${note.noteId}/attachments`, { headers })
        ]);

        if (!contentRes.ok) {
          throw new Error(`HTTP ${contentRes.status}`);
        }

        const text = await contentRes.text();
        const md = htmlToSimpleMarkdown(text);
        setContent(md);

        const imageList: Array<{ attachmentId: string; title: string; dataUrl: string }> = [];

        if (attachmentsRes.ok) {
          const attachments = await attachmentsRes.json();
          const imageAttachments = (attachments || []).filter((att: { mime?: string }) => 
            att.mime && att.mime.startsWith('image/')
          );
          
          for (const att of imageAttachments) {
            try {
              const attContentRes = await fetch(
                `${prefs.instanceUrl || DEFAULT_URL}/etapi/attachments/${att.attachmentId}/content`,
                { headers }
              );
              if (attContentRes.ok) {
                const arrayBuffer = await attContentRes.arrayBuffer();
                const uint8Array = new Uint8Array(arrayBuffer);
                let binary = '';
                for (let i = 0; i < uint8Array.length; i++) {
                  binary += String.fromCharCode(uint8Array[i]);
                }
                const base64 = btoa(binary);
                imageList.push({
                  attachmentId: att.attachmentId,
                  title: att.title || 'image',
                  dataUrl: `data:${att.mime};base64,${base64}`
                });
              }
            } catch (e) {
              console.error("Failed to load attachment:", att.attachmentId);
            }
          }
        }

        if (noteRes.ok) {
          const noteData = await noteRes.json();
          const childIds = noteData.childNoteIds || [];
          
          if (childIds.length > 0) {
            const childPromises = childIds.map((childId: string) =>
              fetch(`${prefs.instanceUrl || DEFAULT_URL}/etapi/notes/${childId}`, { headers })
            );
            const childResponses = await Promise.all(childPromises);
            const childData = await Promise.all(
              childResponses.map(res => res.ok ? res.json() : null)
            );
            const filtered = childData.filter(n => n !== null);
            setChildNotes(filtered);
          }
        }

        setImageNotes(imageList);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load content");
        showToast({ title: "Failed to load note content" });
      } finally {
        setIsLoading(false);
      }
    };

    fetchData();
  }, [note.noteId, prefs.apiToken]);

  const contentMd = content && content.trim()
    ? `# ${note.title}\n\n${error || content}`
    : `# ${note.title}\n\n<span style="color: gray">empty note</span>`;

  const hasAttachments = childNotes.length > 0 || imageNotes.length > 0;
  const subnoteHint = hasAttachments
    ? `*<span style="color: gray">press ctrl+b to view attachments</span>*\n\n---`
    : "";

  const imagesMd = imageNotes.length > 0
    ? `\n\n${imageNotes.map(img => `![](${img.dataUrl})`).join("\n\n")}`
    : "";

  return (
    <Detail
      markdown={subnoteHint + "\n" + contentMd + imagesMd}
      navigationTitle={note.title}
      actions={
        <ActionPanel>
          {childNotes.length > 0 && (
            <ActionPanel.Section title="Subnotes">
              {childNotes.map(child => (
                <Action
                  key={child.noteId}
                  title={child.title || "Untitled"}
                  icon={getIconForType(child.type)}
                  onAction={() => push(<NoteContent note={child} prefs={prefs} />)}
                />
              ))}
            </ActionPanel.Section>
          )}
          {imageNotes.length > 0 && (
            <ActionPanel.Section title="Images">
              {imageNotes.map(img => (
                <Action
                  key={img.attachmentId}
                  title={img.title || "Image"}
                  icon={Icon.Image}
                  onAction={() => {
                    open(`${prefs.instanceUrl || DEFAULT_URL}?noteId=${note.noteId}#/root`);
                    closeMainWindow();
                  }}
                />
              ))}
            </ActionPanel.Section>
          )}
          <Action
            title="Open in Browser"
            icon={Icon.Globe01}
            onAction={() => {
              open(`${prefs.instanceUrl || DEFAULT_URL}?noteId=${note.noteId}#/root`);
              closeMainWindow();
            }}
          />
          <Action
            title="Back"
            icon={Icon.ArrowLeft}
            onAction={pop}
          />
        </ActionPanel>
      }
    />
  );
}

function htmlToSimpleMarkdown(html: string): string {
  let md = html;

  md = md.replace(/<br\s*\/?>/gi, "\n");
  md = md.replace(/<hr\s*\/?>/gi, "\n---\n");

  md = md.replace(/<input[^>]*type="checkbox"[^>]*checked[^>]*\/?>/gi, "[x]");
  md = md.replace(/<input[^>]*type="checkbox"[^>]*\/?>/gi, "[ ]");

  md = md.replace(/<li[^>]*>(.*?)<\/li>/gis, "\n- $1");

  md = md.replace(/<a href="([^"]*)"[^>]*>(.*?)<\/a>/gi, "[$2]($1)");
  md = md.replace(/<b>(.*?)<\/b>/gi, "**$1**");
  md = md.replace(/<strong>(.*?)<\/strong>/gi, "**$1**");
  md = md.replace(/<i>(.*?)<\/i>/gi, "*$1*");
  md = md.replace(/<em>(.*?)<\/em>/gi, "*$1*");
  md = md.replace(/<code>(.*?)<\/code>/gi, "`$1`");
  md = md.replace(/<span[^>]*style="[^"]*font-weight:\s*bold[^"]*"[^>]*>(.*?)<\/span>/gi, "**$1**");
  md = md.replace(/<span[^>]*style="[^"]*font-style:\s*italic[^"]*"[^>]*>(.*?)<\/span>/gi, "*$1*");
  md = md.replace(/<span[^>]*style="[^"]*text-decoration:\s*underline[^"]*"[^>]*>(.*?)<\/span>/gi, "_$1_");
  md = md.replace(/<span[^>]*style="[^"]*color:\s*([^;"]+)[^"]*"[^>]*>(.*?)<\/span>/gi, "$2");
  md = md.replace(/<span[^>]*>(.*?)<\/span>/gi, "$1");
  md = md.replace(/<div[^>]*class="ck ck-widget ck-widget_selected"[^>]*>(.*?)<\/div>/gi, "$1");
  md = md.replace(/<div[^>]*class="ck ck-widget"[^>]*>(.*?)<\/div>/gi, "$1");
  md = md.replace(/<div[^>]*class="ck-content"[^>]*>(.*?)<\/div>/gi, "$1");

  md = md.replace(/<pre[^>]*class="ck ck-widget ck-code-block-widget"[^>]*>(.*?)<\/pre>/gi, "\n```\n$1\n```\n");
  md = md.replace(/<pre[^>]*>(.*?)<\/pre>/gi, "\n```\n$1\n```\n");

  md = md.replace(/<h1[^>]*>(.*?)<\/h1>/gi, "\n# $1\n");
  md = md.replace(/<h2[^>]*>(.*?)<\/h2>/gi, "\n## $1\n");
  md = md.replace(/<h3[^>]*>(.*?)<\/h3>/gi, "\n### $1\n");
  md = md.replace(/<h4[^>]*>(.*?)<\/h4>/gi, "\n#### $1\n");
  md = md.replace(/<h5[^>]*>(.*?)<\/h5>/gi, "\n##### $1\n");
  md = md.replace(/<h6[^>]*>(.*?)<\/h6>/gi, "\n###### $1\n");
  md = md.replace(/<p[^>]*>(.*?)<\/p>/gi, "\n$1\n");
  md = md.replace(/<div[^>]*>(.*?)<\/div>/gi, "\n$1\n");

  md = md.replace(/<ul[^>]*>/gi, "\n");
  md = md.replace(/<\/ul>/gi, "\n");
  md = md.replace(/<ol[^>]*>/gi, "\n");
  md = md.replace(/<\/ol>/gi, "\n");

  md = md.replace(/<[^>]+>/g, "");

  md = md.replace(/&amp;/g, "&");
  md = md.replace(/&lt;/g, "<");
  md = md.replace(/&gt;/g, ">");
  md = md.replace(/&quot;/g, '"');
  md = md.replace(/&nbsp;/g, " ");

  md = md.replace(/\[x\]/gi, "- [x] ");
  md = md.replace(/\[ \]/gi, "- [ ] ");

  md = md.replace(/\n{3,}/g, "\n\n");
  md = md.replace(/^\n+/, "");

  return md.trim();
}

function NewNoteForm({ prefs }: { prefs: Preferences }) {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const { pop } = useNavigation();

  const createNote = async () => {
    if (!title.trim()) {
      showToast({ title: "Title cannot be empty" });
      return;
    }

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json"
      };
      if (prefs.apiToken) {
        headers["Authorization"] = prefs.apiToken;
      }

      showToast({ title: "Creating note..." });

      const today = new Date();
      const dateStr = today.toISOString().split("T")[0];
      const dayOfMonth = String(today.getDate()).padStart(2, "0");
      const dayName = today.toLocaleDateString("de-DE", { weekday: "long" });
      const titlePattern = `${dayOfMonth} - ${dayName}`;

      let dayNoteId: string | null = null;

      const dayResponse = await fetch(
        `${prefs.instanceUrl || DEFAULT_URL}/etapi/calendar/days/${dateStr}`,
        { headers }
      );

      if (dayResponse.ok) {
        const dayData = await dayResponse.json();
        dayNoteId = dayData.noteId;
      } else {
        showToast({ title: `Day note failed: ${dayResponse.status}` });
        dayNoteId = "root";
      }

      const createResponse = await fetch(`${prefs.instanceUrl || DEFAULT_URL}/etapi/create-note`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          parentNoteId: dayNoteId,
          title: title.trim(),
          type: "text",
          mime: "text/html",
          content: content.trim() ? content.trim().replace(/\n/g, "<br>") : ""
        })
      });

      if (!createResponse.ok) {
        const errorText = await createResponse.text();
        throw new Error(`Create failed: ${createResponse.status} - ${errorText}`);
      }

      showToast({ title: "Note created!" });
      pop();
      closeMainWindow();
    } catch (err) {
      showToast({ title: err instanceof Error ? err.message : "Failed to create note" });
    }
  };

  return (
    <Form navigationTitle="New Note" actions={
      <ActionPanel>
        <Action title="Create" icon={Icon.Plus} onAction={createNote} />
        <Action title="Cancel" icon={Icon.XMarkCircle} onAction={pop} />
      </ActionPanel>
    }>
      <Form.TextField
        id="title"
        title="Title"
        placeholder="Note title"
        value={title}
        onChange={setTitle}
      />
      <Form.TextArea
        id="content"
        title="Content"
        placeholder="Note content"
        value={content}
        onChange={setContent}
      />
    </Form>
  );
}

function getIconForType(type: string): Icon {
  switch (type) {
    case "text":
      return Icon.Text;
    case "code":
      return Icon.Terminal;
    case "image":
      return Icon.Image;
    case "file":
      return Icon.Folder;
    case "book":
      return Icon.Book;
    case "relationMap":
      return Icon.Network;
    default:
      return Icon.BlankDocument;
  }
}
