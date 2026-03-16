const getQuizzesToCreate = (adminUserId) => [
    {
        title: 'Data Structures Base',
        description: 'Arrays, Linked Lists, Stacks, and Queues.',
        topic: 'Data Structures',
        difficulty: 'EASY',
        duration: 10,
        attempts: 0,
        icon: 'Database',
        iconBg: 'bg-emerald-500/20 text-emerald-400',
        creator: adminUserId,
        questions: [
            {
                question: 'Which data structure follows LIFO?',
                options: [
                    { id: 'A', text: 'Queue' },
                    { id: 'B', text: 'Stack' },
                    { id: 'C', text: 'Linked List' },
                    { id: 'D', text: 'Tree' }
                ],
                correctId: 'B'
            },
            {
                question: 'Which data structure follows FIFO principle?',
                options: [
                    { id: 'A', text: 'Stack' },
                    { id: 'B', text: 'Queue' },
                    { id: 'C', text: 'Graph' },
                    { id: 'D', text: 'Tree' }
                ],
                correctId: 'B'
            },
            {
                question: 'Which data structure is mainly used for implementing recursion?',
                options: [
                    { id: 'A', text: 'Queue' },
                    { id: 'B', text: 'Stack' },
                    { id: 'C', text: 'Heap' },
                    { id: 'D', text: 'Array' }
                ],
                correctId: 'B'
            },
            {
                question: 'Which data structure is best suited for hierarchical data representation?',
                options: [
                    { id: 'A', text: 'Array' },
                    { id: 'B', text: 'Stack' },
                    { id: 'C', text: 'Tree' },
                    { id: 'D', text: 'Queue' }
                ],
                correctId: 'C'
            },
            {
                question: 'Which data structure uses nodes connected by pointers?',
                options: [
                    { id: 'A', text: 'Array' },
                    { id: 'B', text: 'Linked List' },
                    { id: 'C', text: 'Stack' },
                    { id: 'D', text: 'Queue' }
                ],
                correctId: 'B'
            }
        ]
    },

    {
        title: 'Advanced Graph Algorithms',
        description: 'Master Dijkstra, Bellman-Ford, and Network Flow problems frequently asked in FAANG interviews.',
        topic: 'Algorithms',
        difficulty: 'HARD',
        duration: 15,
        icon: 'Cpu',
        iconBg: 'bg-indigo-500/20 text-indigo-400',
        creator: adminUserId,
        questions: [
            {
                question: 'What is the time complexity of Dijkstra\'s algorithm using a Min-Priority Queue?',
                options: [
                    { id: 'A', text: 'O(V + E)' },
                    { id: 'B', text: 'O(V^2)' },
                    { id: 'C', text: 'O((V + E) log V)' },
                    { id: 'D', text: 'O(E log E)' }
                ],
                correctId: 'C'
            },
            {
                question: 'Which algorithm can handle graphs with negative edge weights?',
                options: [
                    { id: 'A', text: 'Dijkstra\'s Algorithm' },
                    { id: 'B', text: 'Bellman-Ford Algorithm' },
                    { id: 'C', text: 'Prim\'s Algorithm' },
                    { id: 'D', text: 'Kruskal\'s Algorithm' }
                ],
                correctId: 'B'
            },
            {
                question: 'Which algorithm is used to detect negative weight cycles in a graph?',
                options: [
                    { id: 'A', text: 'Bellman-Ford Algorithm' },
                    { id: 'B', text: 'Floyd-Warshall Algorithm' },
                    { id: 'C', text: 'Dijkstra\'s Algorithm' },
                    { id: 'D', text: 'Topological Sort' }
                ],
                correctId: 'A'
            },
            {
                question: 'Which algorithm finds the shortest paths between all pairs of vertices?',
                options: [
                    { id: 'A', text: 'Dijkstra\'s Algorithm' },
                    { id: 'B', text: 'Prim\'s Algorithm' },
                    { id: 'C', text: 'Floyd-Warshall Algorithm' },
                    { id: 'D', text: 'Kruskal\'s Algorithm' }
                ],
                correctId: 'C'
            },
            {
                question: 'Which algorithm is commonly used to find strongly connected components in a directed graph?',
                options: [
                    { id: 'A', text: 'Prim\'s Algorithm' },
                    { id: 'B', text: 'Kosaraju\'s Algorithm' },
                    { id: 'C', text: 'Dijkstra\'s Algorithm' },
                    { id: 'D', text: 'Bellman-Ford Algorithm' }
                ],
                correctId: 'B'
            }
        ]
    },


    {
        title: 'Behavioral Interview Basics',
        description: 'Learn to answer "Tell me about yourself" and STAR method questions effectively.',
        topic: 'HR & Behavioral',
        difficulty: 'EASY',
        duration: 10,
        icon: 'Brain',
        iconBg: 'bg-purple-500/20 text-purple-400',
        creator: adminUserId,
        questions: [
            {
                question: 'What is the main purpose of behavioral interview questions?',
                options: [
                    { id: 'A', text: 'To test programming skills' },
                    { id: 'B', text: 'To understand past behavior and soft skills' },
                    { id: 'C', text: 'To check mathematical ability' },
                    { id: 'D', text: 'To test system design knowledge' }
                ],
                correctId: 'B'
            },
            {
                question: 'Which technique is commonly recommended for answering behavioral interview questions?',
                options: [
                    { id: 'A', text: 'DFS Method' },
                    { id: 'B', text: 'STAR Method' },
                    { id: 'C', text: 'Binary Search Method' },
                    { id: 'D', text: 'Divide and Conquer Method' }
                ],
                correctId: 'B'
            },
            {
                question: 'In the STAR method, what does the letter "A" represent?',
                options: [
                    { id: 'A', text: 'Analysis' },
                    { id: 'B', text: 'Approach' },
                    { id: 'C', text: 'Action' },
                    { id: 'D', text: 'Assessment' }
                ],
                correctId: 'C'
            },
            {
                question: 'Which quality is most commonly evaluated in behavioral interviews?',
                options: [
                    { id: 'A', text: 'Teamwork' },
                    { id: 'B', text: 'Typing speed' },
                    { id: 'C', text: 'Keyboard shortcuts' },
                    { id: 'D', text: 'Monitor resolution' }
                ],
                correctId: 'A'
            },
            {
                question: 'Behavioral interview questions usually focus on which type of examples?',
                options: [
                    { id: 'A', text: 'Hypothetical situations only' },
                    { id: 'B', text: 'Past real-life experiences' },
                    { id: 'C', text: 'Future company plans' },
                    { id: 'D', text: 'Random puzzles' }
                ],
                correctId: 'B'
            }
        ]
    },

    {
        title: 'System Design: Scalability',
        description: 'Load balancing, caching, sharding and other core concepts for designing scalable systems.',
        topic: 'System Design',
        difficulty: 'MEDIUM',
        duration: 60,
        icon: 'Layout',
        iconBg: 'bg-amber-500/20 text-amber-400',
        creator: adminUserId,
        questions: [
            {
                question: 'What does scalability mean in system design?',
                options: [
                    { id: 'A', text: 'Ability of a system to increase storage only' },
                    { id: 'B', text: 'Ability of a system to handle increasing load efficiently' },
                    { id: 'C', text: 'Ability of a system to reduce users' },
                    { id: 'D', text: 'Ability of a system to only increase CPU speed' }
                ],
                correctId: 'B'
            },
            {
                question: 'Which technique distributes incoming network traffic across multiple servers?',
                options: [
                    { id: 'A', text: 'Caching' },
                    { id: 'B', text: 'Load Balancing' },
                    { id: 'C', text: 'Sharding' },
                    { id: 'D', text: 'Indexing' }
                ],
                correctId: 'B'
            },
            {
                question: 'What is horizontal scaling?',
                options: [
                    { id: 'A', text: 'Increasing the power of a single server' },
                    { id: 'B', text: 'Adding more servers to handle load' },
                    { id: 'C', text: 'Reducing database size' },
                    { id: 'D', text: 'Optimizing code only' }
                ],
                correctId: 'B'
            },
            {
                question: 'What is the main purpose of caching in scalable systems?',
                options: [
                    { id: 'A', text: 'To slow down database queries' },
                    { id: 'B', text: 'To reduce latency and database load' },
                    { id: 'C', text: 'To increase network traffic' },
                    { id: 'D', text: 'To replace servers' }
                ],
                correctId: 'B'
            },
            {
                question: 'Which database technique splits data across multiple machines to improve scalability?',
                options: [
                    { id: 'A', text: 'Replication' },
                    { id: 'B', text: 'Sharding' },
                    { id: 'C', text: 'Normalization' },
                    { id: 'D', text: 'Compression' }
                ],
                correctId: 'B'
            }
        ]
    }
];

module.exports = { getQuizzesToCreate };
