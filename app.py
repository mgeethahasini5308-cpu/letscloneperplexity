from flask import Flask, request, jsonify, send_from_directory, Response
from google import genai
from PyPDF2 import PdfReader
import os
import json
import io

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
UPLOAD_DIR = os.path.join(BASE_DIR, 'uploads')
os.makedirs(UPLOAD_DIR, exist_ok=True)

app = Flask(__name__, static_folder=BASE_DIR, static_url_path='')

# Configure Google GenAI client
API_KEY = "AIzaSyDOMlbOFxHzWERIJapyI91peT2UWDmtxi8"
client = genai.Client(api_key=API_KEY)
MODEL = "gemini-2.5-flash"

# In-memory stores
conversations = {}   # session_id -> list of messages
documents = {}       # session_id -> list of {filename, text, page_count}


def extract_pdf_text(file_stream):
    """Extract text from a PDF file using PyPDF2."""
    reader = PdfReader(file_stream)
    pages = []
    for i, page in enumerate(reader.pages):
        text = page.extract_text()
        if text:
            pages.append({'page': i + 1, 'text': text.strip()})
    return pages, len(reader.pages)


def build_rag_context(session_id):
    """Build RAG context string from all uploaded documents for a session."""
    if session_id not in documents or not documents[session_id]:
        return ""

    context_parts = []
    for doc in documents[session_id]:
        context_parts.append(f"\n--- Document: {doc['filename']} ({doc['page_count']} pages) ---")
        for page in doc['pages']:
            context_parts.append(f"\n[Page {page['page']}]\n{page['text']}")

    return "\n".join(context_parts)


def get_system_prompt(session_id):
    """Build system prompt with or without RAG context."""
    base_prompt = (
        "You are Perplexity, a helpful AI search assistant. "
        "Provide clear, concise, well-structured answers. "
        "Use markdown formatting for readability. Be direct and informative."
    )

    rag_context = build_rag_context(session_id)
    if rag_context:
        return (
            f"{base_prompt}\n\n"
            f"The user has uploaded the following documents. Use this content to answer their questions accurately. "
            f"Always cite the document name and page number when referencing information from these documents. "
            f"If the answer is not found in the documents, say so clearly and provide your best general knowledge answer.\n"
            f"\n=== UPLOADED DOCUMENTS ==={rag_context}\n=== END DOCUMENTS ==="
        )
    return base_prompt


# ===== Routes =====

@app.route('/')
def index():
    return send_from_directory(BASE_DIR, 'index.html')


@app.route('/api/upload', methods=['POST'])
def upload_file():
    """Upload a PDF file, extract text, and store for RAG."""
    try:
        if 'file' not in request.files:
            return jsonify({'error': 'No file provided'}), 400

        file = request.files['file']
        session_id = request.form.get('session_id', 'default')

        if file.filename == '':
            return jsonify({'error': 'No file selected'}), 400

        if not file.filename.lower().endswith('.pdf'):
            return jsonify({'error': 'Only PDF files are supported'}), 400

        # Read file into memory
        file_bytes = file.read()
        file_stream = io.BytesIO(file_bytes)

        # Extract text using PyPDF2
        pages, page_count = extract_pdf_text(file_stream)

        if not pages:
            return jsonify({'error': 'Could not extract any text from the PDF'}), 400

        # Store document for RAG
        if session_id not in documents:
            documents[session_id] = []

        doc_entry = {
            'filename': file.filename,
            'pages': pages,
            'page_count': page_count,
            'total_chars': sum(len(p['text']) for p in pages)
        }
        documents[session_id].append(doc_entry)

        # Save file to disk (optional, for reference)
        save_path = os.path.join(UPLOAD_DIR, f"{session_id}_{file.filename}")
        with open(save_path, 'wb') as f:
            f.write(file_bytes)

        print(f"[UPLOAD] {file.filename} | {page_count} pages | {doc_entry['total_chars']} chars | session: {session_id}")

        return jsonify({
            'status': 'success',
            'filename': file.filename,
            'page_count': page_count,
            'total_chars': doc_entry['total_chars'],
            'documents': [
                {'filename': d['filename'], 'page_count': d['page_count'], 'total_chars': d['total_chars']}
                for d in documents[session_id]
            ]
        })

    except Exception as e:
        print(f"[UPLOAD ERROR] {str(e)}")
        return jsonify({'error': f'Failed to process PDF: {str(e)}'}), 500


@app.route('/api/documents', methods=['GET'])
def list_documents():
    """List uploaded documents for a session."""
    session_id = request.args.get('session_id', 'default')
    docs = documents.get(session_id, [])
    return jsonify({
        'documents': [
            {'filename': d['filename'], 'page_count': d['page_count'], 'total_chars': d['total_chars']}
            for d in docs
        ]
    })


@app.route('/api/documents/remove', methods=['POST'])
def remove_document():
    """Remove a specific document from the session."""
    data = request.get_json()
    session_id = data.get('session_id', 'default')
    filename = data.get('filename', '')

    if session_id in documents:
        documents[session_id] = [d for d in documents[session_id] if d['filename'] != filename]

    return jsonify({'status': 'removed'})


@app.route('/api/chat', methods=['POST'])
def chat():
    """Handle chat messages and return AI response with RAG context."""
    try:
        data = request.get_json()
        user_message = data.get('message', '').strip()
        session_id = data.get('session_id', 'default')

        if not user_message:
            return jsonify({'error': 'Empty message'}), 400

        if session_id not in conversations:
            conversations[session_id] = []

        conversations[session_id].append({
            'role': 'user',
            'parts': [{'text': user_message}]
        })

        history = conversations[session_id][-20:]
        system_prompt = get_system_prompt(session_id)

        response = client.models.generate_content(
            model=MODEL,
            contents=history,
            config={
                'system_instruction': system_prompt,
                'temperature': 0.7,
                'max_output_tokens': 4096,
            }
        )

        assistant_text = response.text

        conversations[session_id].append({
            'role': 'model',
            'parts': [{'text': assistant_text}]
        })

        return jsonify({
            'response': assistant_text,
            'session_id': session_id
        })

    except Exception as e:
        error_msg = str(e)
        print(f"[ERROR] {error_msg}")
        return jsonify({'error': error_msg}), 500


@app.route('/api/chat/stream', methods=['POST'])
def chat_stream():
    """Handle chat messages with streaming response and RAG context."""
    try:
        data = request.get_json()
        user_message = data.get('message', '').strip()
        session_id = data.get('session_id', 'default')

        if not user_message:
            return jsonify({'error': 'Empty message'}), 400

        if session_id not in conversations:
            conversations[session_id] = []

        conversations[session_id].append({
            'role': 'user',
            'parts': [{'text': user_message}]
        })

        history = conversations[session_id][-20:]
        system_prompt = get_system_prompt(session_id)

        def generate():
            full_response = ""
            try:
                response = client.models.generate_content_stream(
                    model=MODEL,
                    contents=history,
                    config={
                        'system_instruction': system_prompt,
                        'temperature': 0.7,
                        'max_output_tokens': 4096,
                    }
                )
                for chunk in response:
                    if chunk.text:
                        full_response += chunk.text
                        yield f"data: {json.dumps({'chunk': chunk.text})}\n\n"

                conversations[session_id].append({
                    'role': 'model',
                    'parts': [{'text': full_response}]
                })
                yield f"data: {json.dumps({'done': True})}\n\n"

            except Exception as e:
                yield f"data: {json.dumps({'error': str(e)})}\n\n"

        return Response(generate(), mimetype='text/event-stream',
                        headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'})

    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/api/clear', methods=['POST'])
def clear_history():
    """Clear conversation history and documents for a session."""
    data = request.get_json()
    session_id = data.get('session_id', 'default')
    conversations.pop(session_id, None)
    documents.pop(session_id, None)
    return jsonify({'status': 'cleared'})


if __name__ == '__main__':
    print("=" * 50)
    print("  Perplexity Clone - Backend Running")
    print(f"  Model: {MODEL}")
    print("  Features: Chat + PDF RAG")
    print("  URL: http://127.0.0.1:5000")
    print("=" * 50)
    app.run(host='127.0.0.1', port=5000, debug=True)
