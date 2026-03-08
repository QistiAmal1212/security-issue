import React, { useState, useRef, useEffect } from 'react';
import { 
  FileText, 
  Save, 
  Trash2, 
  Plus, 
  Lock, 
  Settings, 
  UserCheck, 
  Camera, 
  Bold, 
  Italic, 
  Type, 
  Palette,
  ChevronLeft,
  Menu,
  X,
  ShieldCheck,
  EyeOff
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// Declare faceapi global
declare const faceapi: any;

// Types
interface Document {
  id: string;
  title: string;
  content: string;
  faceDescriptor: number[]; // Store the 128-float descriptor
  faceImage: string; // Keep for visual preview
  lastModified: number;
}

export default function App() {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [currentDoc, setCurrentDoc] = useState<Document | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [activeTab, setActiveTab] = useState<'editor' | 'wfh' | 'settings'>('editor');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [scanType, setScanType] = useState<'save' | 'open' | null>(null);
  const [pendingDocId, setPendingDocId] = useState<string | null>(null);

  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [modelsLoaded, setModelsLoaded] = useState(false);
  const [isShoulderSurfingDetected, setIsShoulderSurfingDetected] = useState(false);

  const editorRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const backgroundVideoRef = useRef<HTMLVideoElement>(null);

  // Load face-api models
  useEffect(() => {
    const loadModels = async () => {
      try {
        const MODEL_URL = 'https://raw.githubusercontent.com/vladmandic/face-api/master/model/';
        await Promise.all([
          faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
          faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
          faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
        ]);
        setModelsLoaded(true);
        console.log("Face-api models loaded");
      } catch (err) {
        console.error("Error loading face-api models", err);
      }
    };
    loadModels();
  }, []);

  // Shoulder Surfing Protection Loop
  useEffect(() => {
    let interval: any;
    let stream: MediaStream | null = null;

    const startMonitoring = async () => {
      if (currentDoc && !isLocked && modelsLoaded) {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true });
          if (backgroundVideoRef.current) {
            backgroundVideoRef.current.srcObject = stream;
          }

          interval = setInterval(async () => {
            if (backgroundVideoRef.current && modelsLoaded) {
              const detections = await faceapi.detectAllFaces(
                backgroundVideoRef.current,
                new faceapi.TinyFaceDetectorOptions()
              );
              
              if (detections.length > 1) {
                setIsShoulderSurfingDetected(true);
              } else {
                setIsShoulderSurfingDetected(false);
              }
            }
          }, 2000); // Check every 2 seconds
        } catch (err) {
          console.error("Shoulder surfing monitoring failed", err);
        }
      } else {
        setIsShoulderSurfingDetected(false);
        if (stream) {
          stream.getTracks().forEach(track => track.stop());
        }
        if (interval) clearInterval(interval);
      }
    };

    startMonitoring();

    return () => {
      if (interval) clearInterval(interval);
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
    };
  }, [currentDoc, isLocked, modelsLoaded]);

  // Load documents from localStorage
  useEffect(() => {
    const saved = localStorage.getItem('trust_docs');
    if (saved) {
      try {
        setDocuments(JSON.parse(saved));
      } catch (e) {
        console.error("Failed to parse documents", e);
      }
    }
  }, []);

  // Save documents to localStorage
  const saveToStorage = (docs: Document[]) => {
    localStorage.setItem('trust_docs', JSON.stringify(docs));
    setDocuments(docs);
  };

  // Face Scan Logic
  const startScan = (type: 'save' | 'open', docId?: string) => {
    setScanType(type);
    setVerificationError(null);
    setIsProcessing(false);
    if (docId) setPendingDocId(docId);
    setIsScanning(true);
    
    // Start webcam
    navigator.mediaDevices.getUserMedia({ video: true })
      .then(stream => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      })
      .catch(err => {
        console.error("Webcam error", err);
        alert("Camera access is required for High-Trust verification.");
        setIsScanning(false);
      });
  };

  const completeScan = async () => {
    if (!modelsLoaded) {
      alert("Security models are still loading. Please wait.");
      return;
    }

    setIsProcessing(true);
    setVerificationError(null);

    try {
      if (!videoRef.current) return;

      // Detect face and compute descriptor
      const detection = await faceapi.detectSingleFace(
        videoRef.current, 
        new faceapi.TinyFaceDetectorOptions()
      ).withFaceLandmarks().withFaceDescriptor();

      if (!detection) {
        setVerificationError("Biometric Error: No face detected. Please ensure your face is clearly visible in the frame. (Hand/Object scan rejected)");
        setIsProcessing(false);
        return;
      }

      // Capture face image for preview
      let faceImage = "";
      if (canvasRef.current) {
        const canvas = canvasRef.current;
        canvas.width = 160;
        canvas.height = 120;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
          faceImage = canvas.toDataURL('image/jpeg', 0.5);
        }
      }

      const currentDescriptor = Array.from(detection.descriptor) as number[];

      if (scanType === 'save') {
        // Save the descriptor and image
        handleSave(currentDescriptor, faceImage);
        closeScanner();
      } else if (scanType === 'open' && pendingDocId) {
        const doc = documents.find(d => d.id === pendingDocId);
        if (doc) {
          // Compare descriptors using Euclidean distance
          const distance = faceapi.euclideanDistance(currentDescriptor, doc.faceDescriptor);
          
          // Threshold for face recognition (usually 0.6 is good for TinyFaceDetector)
          const threshold = 0.55;
          
          if (distance < threshold) {
            setCurrentDoc(doc);
            setIsLocked(false);
            closeScanner();
            if (editorRef.current) {
              editorRef.current.innerHTML = doc.content;
            }
          } else {
            setVerificationError("Access Denied: Biometric signature does not match the document owner. Identity mismatch.");
          }
        }
      }
    } catch (err) {
      console.error("Scan error", err);
      setVerificationError("System Error: Biometric analysis failed. Please try again.");
    } finally {
      setIsProcessing(false);
    }
  };

  const closeScanner = () => {
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach(track => track.stop());
    }
    setIsScanning(false);
    setScanType(null);
    setPendingDocId(null);
    setVerificationError(null);
    setIsProcessing(false);
  };

  const createNewDoc = () => {
    const newDoc: Document = {
      id: Date.now().toString(),
      title: "Untitled Document",
      content: "",
      faceDescriptor: [],
      faceImage: "",
      lastModified: Date.now()
    };
    setCurrentDoc(newDoc);
    setIsLocked(false);
    if (editorRef.current) {
      editorRef.current.innerHTML = "";
    }
  };

  const handleSave = (faceDescriptor: number[], faceImage: string) => {
    if (!currentDoc) return;

    const content = editorRef.current?.innerHTML || "";
    const updatedDoc = {
      ...currentDoc,
      content,
      faceDescriptor: currentDoc.faceDescriptor.length > 0 ? currentDoc.faceDescriptor : faceDescriptor,
      faceImage: currentDoc.faceImage || faceImage,
      lastModified: Date.now()
    };

    const newDocs = documents.filter(d => d.id !== updatedDoc.id);
    newDocs.unshift(updatedDoc);
    saveToStorage(newDocs);
    setCurrentDoc(updatedDoc);
    alert("Document saved securely with biometric signature.");
  };

  const deleteDoc = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm("Delete this document?")) {
      const newDocs = documents.filter(d => d.id !== id);
      saveToStorage(newDocs);
      if (currentDoc?.id === id) {
        setCurrentDoc(null);
      }
    }
  };

  // Rich Text Commands with !important injection
  const execCommand = (command: string, value?: string) => {
    if (isLocked) return;
    
    // For this specific "Trust" requirement, we'll use a custom approach
    // to ensure !important is injected. Standard execCommand doesn't do this.
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return;

    const range = selection.getRangeAt(0);
    const span = document.createElement('span');
    
    switch(command) {
      case 'bold':
        span.style.setProperty('font-weight', 'bold', 'important');
        break;
      case 'fontSize':
        span.style.setProperty('font-size', value || '16px', 'important');
        break;
      case 'foreColor':
        span.style.setProperty('color', value || 'black', 'important');
        break;
    }

    try {
      span.appendChild(range.extractContents());
      range.insertNode(span);
    } catch (e) {
      // Fallback to basic execCommand if range is tricky
      document.execCommand(command, false, value);
    }
  };

  return (
    <div className="flex h-screen bg-zinc-50 font-sans overflow-hidden">
      {/* Sidebar */}
      <AnimatePresence>
        {sidebarOpen && (
          <motion.aside 
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 300, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            className="border-r border-zinc-200 bg-white flex flex-col z-20"
          >
            <div className="p-6 border-b border-zinc-100 flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-zinc-800">
                <ShieldCheck className="text-emerald-600" size={24} />
                <span>TRUST EDITOR</span>
              </div>
              <button onClick={() => setSidebarOpen(false)} className="text-zinc-400 hover:text-zinc-600">
                <ChevronLeft size={20} />
              </button>
            </div>

            <div className="p-4">
              <button 
                onClick={createNewDoc}
                className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white py-2.5 rounded-lg transition-colors font-medium shadow-sm"
              >
                <Plus size={18} />
                New Document
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 pb-4">
              <h3 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-4 px-2">Recent Drafts</h3>
              <div className="space-y-1">
                {documents.map(doc => (
                  <div 
                    key={doc.id}
                    onClick={() => startScan('open', doc.id)}
                    className={`group flex items-center justify-between p-3 rounded-lg cursor-pointer transition-all ${currentDoc?.id === doc.id ? 'bg-emerald-50 text-emerald-700' : 'hover:bg-zinc-100 text-zinc-600'}`}
                  >
                    <div className="flex items-center gap-3 overflow-hidden">
                      <FileText size={18} className={currentDoc?.id === doc.id ? 'text-emerald-600' : 'text-zinc-400'} />
                      <span className="truncate font-medium">{doc.title}</span>
                    </div>
                    <button 
                      onClick={(e) => deleteDoc(doc.id, e)}
                      className="opacity-0 group-hover:opacity-100 p-1 hover:bg-zinc-200 rounded text-zinc-400 hover:text-red-500 transition-all"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
                {documents.length === 0 && (
                  <div className="text-center py-8 text-zinc-400 text-sm italic">
                    No documents saved.
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 border-t border-zinc-100 bg-zinc-50/50">
              <div className="flex items-center gap-3 text-zinc-500 text-sm">
                <div className="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-700 font-bold">
                  QA
                </div>
                <div>
                  <p className="font-semibold text-zinc-700">Internal User</p>
                  <p className="text-xs">Security Level: High</p>
                </div>
              </div>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <main className="flex-1 flex flex-col relative">
        {/* Top Navigation */}
        <header className="h-16 border-b border-zinc-200 bg-white flex items-center justify-between px-6 z-10">
          <div className="flex items-center gap-6">
            {!sidebarOpen && (
              <button onClick={() => setSidebarOpen(true)} className="text-zinc-500 hover:text-zinc-800">
                <Menu size={20} />
              </button>
            )}
            <nav className="flex items-center gap-1">
              <button 
                onClick={() => setActiveTab('editor')}
                className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${activeTab === 'editor' ? 'bg-zinc-100 text-zinc-900' : 'text-zinc-500 hover:text-zinc-800'}`}
              >
                Internal Editor
              </button>
              <button 
                onClick={() => setActiveTab('wfh')}
                className={`px-4 py-2 rounded-md text-sm font-medium flex items-center gap-2 transition-colors ${activeTab === 'wfh' ? 'bg-zinc-100 text-zinc-900' : 'text-zinc-400 cursor-not-allowed'}`}
              >
                WFH Access <Lock size={14} />
              </button>
              <button 
                onClick={() => setActiveTab('settings')}
                className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${activeTab === 'settings' ? 'bg-zinc-100 text-zinc-900' : 'text-zinc-500 hover:text-zinc-800'}`}
              >
                Settings
              </button>
            </nav>
          </div>

          <div className="flex items-center gap-3">
            {currentDoc && (
              <button 
                onClick={() => startScan('save')}
                className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-md text-sm font-medium transition-colors shadow-sm"
              >
                <Save size={16} />
                Secure Save
              </button>
            )}
            <button className="p-2 text-zinc-400 hover:text-zinc-600">
              <Settings size={20} />
            </button>
          </div>
        </header>

        {/* Editor Area */}
        <div className="flex-1 overflow-hidden flex flex-col">
          {activeTab === 'editor' ? (
            currentDoc ? (
              <div className="flex-1 flex flex-col bg-zinc-100/50 p-8 overflow-y-auto">
                <div className="max-w-4xl w-full mx-auto flex flex-col gap-6">
                  {/* Title Input */}
                  <input 
                    type="text" 
                    value={currentDoc.title}
                    onChange={(e) => setCurrentDoc({...currentDoc, title: e.target.value})}
                    placeholder="Document Title"
                    className="bg-transparent text-3xl font-bold text-zinc-800 focus:outline-none placeholder:text-zinc-300"
                  />

                  {/* Toolbar */}
                  <div className="bg-white border border-zinc-200 rounded-xl shadow-sm p-2 flex items-center gap-1 sticky top-0 z-10">
                    <button onClick={() => execCommand('bold')} className="p-2 hover:bg-zinc-100 rounded text-zinc-600 transition-colors" title="Bold">
                      <Bold size={18} />
                    </button>
                    <button onClick={() => execCommand('italic')} className="p-2 hover:bg-zinc-100 rounded text-zinc-600 transition-colors" title="Italic">
                      <Italic size={18} />
                    </button>
                    <div className="w-px h-6 bg-zinc-200 mx-1" />
                    <button onClick={() => execCommand('fontSize', '24px')} className="p-2 hover:bg-zinc-100 rounded text-zinc-600 transition-colors" title="Large Text">
                      <Type size={18} />
                    </button>
                    <button onClick={() => execCommand('foreColor', '#e11d48')} className="p-2 hover:bg-zinc-100 rounded text-rose-600 transition-colors" title="Red Text">
                      <Palette size={18} />
                    </button>
                    <button onClick={() => execCommand('foreColor', '#059669')} className="p-2 hover:bg-zinc-100 rounded text-emerald-600 transition-colors" title="Green Text">
                      <Palette size={18} />
                    </button>
                    <div className="flex-1" />
                    <div className="flex items-center gap-2 px-3 py-1 bg-emerald-50 text-emerald-700 rounded-full text-xs font-bold uppercase tracking-wider">
                      <UserCheck size={12} />
                      Verified Session
                    </div>
                  </div>

                  {/* Editor Canvas */}
                  <div className="relative group">
                    <div 
                      ref={editorRef}
                      contentEditable={!isLocked && !isShoulderSurfingDetected}
                      className={`editor-content min-h-[800px] w-full bg-white border border-zinc-200 rounded-xl shadow-sm p-12 text-lg text-zinc-800 leading-relaxed transition-all ${isLocked || isShoulderSurfingDetected ? 'blur-xl pointer-events-none' : ''}`}
                      onInput={() => {
                        // Optional: auto-save logic could go here
                      }}
                    />

                    <AnimatePresence>
                      {isShoulderSurfingDetected && (
                        <motion.div 
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          className="absolute inset-0 flex items-center justify-center z-20 bg-white/40 backdrop-blur-sm rounded-xl"
                        >
                          <div className="bg-rose-600 text-white px-6 py-3 rounded-full font-bold shadow-2xl flex items-center gap-3 animate-pulse">
                            <EyeOff size={20} />
                            Privacy Alert: Multiple Faces Detected
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {isLocked && !isShoulderSurfingDetected && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/40 backdrop-blur-sm rounded-xl">
                        <div className="bg-white p-8 rounded-2xl shadow-2xl border border-zinc-200 flex flex-col items-center gap-4 max-w-sm text-center">
                          <div className="w-16 h-16 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center">
                            <Lock size={32} />
                          </div>
                          <h2 className="text-xl font-bold text-zinc-800">Editor Locked</h2>
                          <p className="text-zinc-500">Biometric verification required to access this document.</p>
                          <button 
                            onClick={() => startScan('open', currentDoc.id)}
                            className="mt-2 w-full bg-zinc-900 text-white py-3 rounded-xl font-bold hover:bg-zinc-800 transition-colors"
                          >
                            Re-verify Identity
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Floating Security Monitor */}
                    {!isLocked && (
                      <div className="absolute bottom-6 right-6 w-48 group/monitor">
                        <div className="bg-zinc-900 rounded-2xl overflow-hidden border-2 border-emerald-500/50 shadow-2xl aspect-video relative">
                          <video 
                            ref={backgroundVideoRef} 
                            autoPlay 
                            muted 
                            playsInline 
                            className="w-full h-full object-cover scale-x-[-1]" 
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent pointer-events-none" />
                          <div className="absolute bottom-2 left-2 flex items-center gap-1.5">
                            <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" />
                            <span className="text-[10px] font-bold text-white uppercase tracking-widest">Privacy Monitor</span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-zinc-400 bg-zinc-50">
                <div className="flex flex-col items-center gap-6 max-w-md text-center">
                  <div className="w-24 h-24 bg-zinc-100 rounded-full flex items-center justify-center text-zinc-300">
                    <FileText size={48} />
                  </div>
                  <div>
                    <h2 className="text-2xl font-bold text-zinc-800 mb-2">No Document Selected</h2>
                    <p className="text-zinc-500">Select a document from the sidebar or create a new one to start editing securely.</p>
                  </div>
                  <button 
                    onClick={createNewDoc}
                    className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-6 py-3 rounded-xl font-bold transition-all shadow-lg shadow-emerald-200"
                  >
                    <Plus size={20} />
                    Create New Draft
                  </button>
                </div>
              </div>
            )
          ) : activeTab === 'wfh' ? (
            <div className="flex-1 flex flex-col items-center justify-center bg-zinc-50 p-12">
               <div className="max-w-md text-center space-y-6">
                <div className="relative inline-block">
                  <div className="w-32 h-32 bg-zinc-200 rounded-full flex items-center justify-center text-zinc-400">
                    <Lock size={64} />
                  </div>
                  <div className="absolute -bottom-2 -right-2 bg-rose-500 text-white p-2 rounded-full border-4 border-zinc-50">
                    <X size={20} />
                  </div>
                </div>
                <div>
                  <h2 className="text-3xl font-bold text-zinc-800 mb-3">WFH Access Restricted</h2>
                  <p className="text-zinc-500 leading-relaxed">
                    Remote access is currently disabled for your security profile. High-Trust documents can only be edited from authorized internal network nodes.
                  </p>
                </div>
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-sm font-medium">
                  Contact your IT Security Administrator to request a temporary bypass token.
                </div>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center bg-zinc-50 p-12">
               <div className="max-w-2xl w-full bg-white border border-zinc-200 rounded-2xl shadow-sm p-8">
                <h2 className="text-2xl font-bold text-zinc-800 mb-8 flex items-center gap-3">
                  <Settings className="text-zinc-400" />
                  System Settings
                </h2>
                
                <div className="space-y-8">
                  <section>
                    <h3 className="text-sm font-bold text-zinc-400 uppercase tracking-widest mb-4">Biometrics</h3>
                    <div className="flex items-center justify-between p-4 bg-zinc-50 rounded-xl border border-zinc-100">
                      <div>
                        <p className="font-bold text-zinc-700">Face-ID Verification</p>
                        <p className="text-sm text-zinc-500">Require face scan on every document open</p>
                      </div>
                      <div className="w-12 h-6 bg-emerald-500 rounded-full relative">
                        <div className="absolute right-1 top-1 w-4 h-4 bg-white rounded-full shadow-sm" />
                      </div>
                    </div>
                  </section>

                  <section>
                    <h3 className="text-sm font-bold text-zinc-400 uppercase tracking-widest mb-4">Storage</h3>
                    <div className="flex items-center justify-between p-4 bg-zinc-50 rounded-xl border border-zinc-100">
                      <div>
                        <p className="font-bold text-zinc-700">Local Persistence</p>
                        <p className="text-sm text-zinc-500">Documents are stored in browser localStorage</p>
                      </div>
                      <button 
                        onClick={() => {
                          if(confirm("Clear all local data? This cannot be undone.")) {
                            localStorage.removeItem('trust_docs');
                            setDocuments([]);
                            setCurrentDoc(null);
                          }
                        }}
                        className="text-rose-600 font-bold text-sm hover:underline"
                      >
                        Clear Storage
                      </button>
                    </div>
                  </section>

                  <section>
                    <h3 className="text-sm font-bold text-zinc-400 uppercase tracking-widest mb-4">About</h3>
                    <p className="text-zinc-500 text-sm leading-relaxed">
                      High-Trust Editor v1.0.0-prototype. Designed for maximum data sovereignty and internal compliance.
                    </p>
                  </section>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Hidden Video for Background Monitoring (Now moved to Editor UI) */}
        {!currentDoc && <video ref={backgroundVideoRef} autoPlay muted playsInline className="hidden" />}

        {/* Face Scan Overlay */}
        <AnimatePresence>
          {isScanning && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-900/90 backdrop-blur-md"
            >
              <div className="max-w-md w-full flex flex-col items-center gap-8 p-8">
                <div className="text-center space-y-2">
                  <h2 className="text-2xl font-bold text-white">Biometric Verification</h2>
                  <p className="text-zinc-400">
                    {scanType === 'save' 
                      ? "Scanning face to sign this document..." 
                      : "Verifying identity to unlock document access..."}
                  </p>
                </div>

                {/* Face Comparison View */}
                <div className="flex items-center gap-4">
                  <div className="relative">
                    <div className="w-48 h-48 rounded-full overflow-hidden border-4 border-emerald-500 shadow-[0_0_30px_rgba(16,185,129,0.4)] relative">
                      <video 
                        ref={videoRef} 
                        autoPlay 
                        muted 
                        playsInline
                        className="w-full h-full object-cover scale-x-[-1]"
                      />
                      <canvas ref={canvasRef} className="hidden" />
                    </div>
                    <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest text-center mt-2">Live Feed</p>
                  </div>

                  {scanType === 'open' && pendingDocId && (
                    <div className="flex flex-col items-center">
                      <div className="w-24 h-24 rounded-full overflow-hidden border-2 border-zinc-700 bg-zinc-800 flex items-center justify-center">
                        {documents.find(d => d.id === pendingDocId)?.faceImage ? (
                          <img 
                            src={documents.find(d => d.id === pendingDocId)?.faceImage} 
                            alt="Registered" 
                            className="w-full h-full object-cover grayscale opacity-50"
                          />
                        ) : (
                          <UserCheck className="text-zinc-600" size={32} />
                        )}
                      </div>
                      <p className="text-[10px] font-bold text-zinc-500 uppercase tracking-widest text-center mt-2">Registered</p>
                    </div>
                  )}
                </div>

                {verificationError && (
                  <motion.div 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="w-full p-4 bg-rose-500/20 border border-rose-500/50 rounded-xl text-rose-200 text-sm text-center font-medium"
                  >
                    {verificationError}
                  </motion.div>
                )}

                <div className="flex flex-col gap-3 w-full">
                  <button 
                    onClick={completeScan}
                    disabled={isProcessing}
                    className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:bg-zinc-700 text-white py-4 rounded-xl font-bold transition-all shadow-lg shadow-emerald-900/40 flex items-center justify-center gap-2"
                  >
                    {isProcessing ? (
                      <>
                        <motion.div 
                          animate={{ rotate: 360 }}
                          transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
                          className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full"
                        />
                        Processing...
                      </>
                    ) : (
                      <>
                        <UserCheck size={20} />
                        {scanType === 'save' ? "Capture & Register Face" : "Verify Identity"}
                      </>
                    )}
                  </button>

                  <button 
                    onClick={closeScanner}
                    disabled={isProcessing}
                    className="w-full py-2 rounded-xl font-bold text-zinc-500 hover:text-zinc-400 transition-colors text-sm"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
